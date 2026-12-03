-- 006e 数据规则（P-10）：默认访问（给已有该操作的人补可见范围）、共享规则（把一批记录的某些操作给指定成员 / 角色）、
-- 限制规则（对选中的人收窄某操作「仍然允许的范围」，优先级最高）。每家公司一套，行级安全同其它业务表。
SET ROLE tradvoy_owner;
CREATE TABLE app.data_rules (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('default', 'share', 'restrict')),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9-]{1,39}$'),
  name text NOT NULL,
  object text NOT NULL,
  user_ids uuid[] NOT NULL DEFAULT '{}',
  role_ids uuid[] NOT NULL DEFAULT '{}',
  -- { view?: 范围, edit?: 范围, delete?: 范围 }；范围见 shared/data-rules.ts（all / own / created / ids / filter）
  ops jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true,
  version int NOT NULL DEFAULT 1,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, key)
);
CREATE TRIGGER touch BEFORE UPDATE ON app.data_rules FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
-- 每个业务请求按「当前人或他的角色」取启用中的规则
CREATE INDEX data_rules_users ON app.data_rules USING gin (user_ids) WHERE enabled;
CREATE INDEX data_rules_roles ON app.data_rules USING gin (role_ids) WHERE enabled;
ALTER TABLE app.data_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.data_rules FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.data_rules USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
RESET ROLE;
GRANT SELECT, INSERT, DELETE ON app.data_rules TO tradvoy_app;
-- 身份 / 归属列（tenant_id、id、key、created_by、created_at）不给改
GRANT UPDATE (kind, name, object, user_ids, role_ids, ops, enabled, version, updated_at) ON app.data_rules TO tradvoy_app;
