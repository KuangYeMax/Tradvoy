-- 001 底座：角色、schema、租户（我方公司）、用户、成员、角色权限、会话、邀请、个人 API 密钥、审计、附件。
-- 由超级用户执行；对象一律归 tradvoy_owner 所有，应用用 tradvoy_app 连接（不是表主人、不能绕过行级安全）。
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tradvoy_owner') THEN CREATE ROLE tradvoy_owner NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tradvoy_auth') THEN CREATE ROLE tradvoy_auth NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tradvoy_app') THEN CREATE ROLE tradvoy_app LOGIN NOSUPERUSER NOBYPASSRLS; END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION tradvoy_owner;
GRANT USAGE ON SCHEMA app TO tradvoy_app, tradvoy_auth;
SET ROLE tradvoy_owner;

-- 当前请求的公司 / 用户：只在本事务有效（set_config(..., true)），连接池不串号。没设公司时为 NULL，策略匹配不到任何行。
CREATE FUNCTION app.tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app.user_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE SEQUENCE app.tenant_no_seq;
CREATE TABLE app.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no int NOT NULL UNIQUE DEFAULT nextval('app.tenant_no_seq'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  default_locale text NOT NULL DEFAULT 'zh-CN',
  time_zone text NOT NULL DEFAULT 'Asia/Shanghai',
  currency text NOT NULL DEFAULT 'CNY',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  address text NOT NULL DEFAULT '',
  tax_id text NOT NULL DEFAULT '',
  logo_attachment_id uuid,
  approvals_enabled boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER touch BEFORE UPDATE ON app.tenants FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE app.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  username citext UNIQUE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  password_hash text,
  password_changed_at timestamptz,
  locale text,
  appearance jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_platform_admin boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER touch BEFORE UPDATE ON app.users FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- 角色：每家公司一套。permissions 是配置（页面、对象操作范围、四项销售能力），不是记录之间的关系。
CREATE TABLE app.roles (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  name text NOT NULL,
  builtin boolean NOT NULL DEFAULT false,
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, key)
);
CREATE TRIGGER touch BEFORE UPDATE ON app.roles FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE app.memberships (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES app.roles(tenant_id, id)
);
CREATE INDEX memberships_user ON app.memberships(user_id);
CREATE INDEX memberships_role ON app.memberships(tenant_id, role_id);
CREATE TRIGGER touch BEFORE UPDATE ON app.memberships FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- 会话：只存令牌摘要；只能经 tradvoy_auth 的函数读写。
CREATE TABLE app.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  tenant_id uuid REFERENCES app.tenants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_user ON app.sessions(user_id) WHERE revoked_at IS NULL;

CREATE TABLE app.invitations (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  email citext NOT NULL,
  role_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  invited_by uuid REFERENCES app.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES app.roles(tenant_id, id)
);
CREATE INDEX invitations_pending ON app.invitations(tenant_id, created_at DESC) WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE app.api_keys (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  token_hash text NOT NULL UNIQUE,
  last4 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, user_id) REFERENCES app.memberships(tenant_id, user_id) ON DELETE CASCADE
);
CREATE INDEX api_keys_user ON app.api_keys(tenant_id, user_id);

-- 审计：只追加。
CREATE TABLE app.audit_log (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES app.users(id),
  action text NOT NULL,
  object text NOT NULL,
  record_id uuid,
  changes jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_id text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_record ON app.audit_log(tenant_id, object, record_id, at DESC);
CREATE INDEX audit_log_at ON app.audit_log(tenant_id, at DESC);

CREATE TABLE app.attachments (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  object text NOT NULL,
  record_id uuid,
  file_name text NOT NULL,
  mime text NOT NULL,
  size bigint NOT NULL CHECK (size >= 0),
  storage_key text NOT NULL,
  created_by uuid REFERENCES app.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id)
);
CREATE INDEX attachments_record ON app.attachments(tenant_id, object, record_id);
ALTER TABLE app.tenants ADD CONSTRAINT tenants_logo FOREIGN KEY (id, logo_attachment_id) REFERENCES app.attachments(tenant_id, id) DEFERRABLE INITIALLY DEFERRED;
