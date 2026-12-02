-- 006a 特权函数加固（PR #2 审查 1、2）：
-- 1. 没有调用人 / 公司上下文时一律拒绝（不再靠 NULL 比较）；改密码、撤会话都要先有已认证的调用人。
-- 2. 「本人全局登出」和「管理员撤销本公司会话」分成两个函数：管理员只能撤销成员落在本公司的会话，碰不到他在别家公司的登录。
-- 3. 应用账号只保留业务确实调用的特权函数的执行权；内部辅助函数（is_admin、require_platform_admin、keep_last_admin）收回。
SET ROLE tradvoy_owner;

-- 已认证调用人；没有就拒绝。
CREATE FUNCTION app.require_user() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u uuid := app.user_id();
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
  RETURN u;
END $$;

-- 当前公司管理员对本公司成员；任一上下文缺失都拒绝。
CREATE FUNCTION app.require_admin_over(p_user uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u uuid := app.require_user(); t uuid := app.tenant_id();
BEGIN
  IF t IS NULL OR p_user IS NULL OR NOT app.is_admin(t, u)
     OR NOT EXISTS (SELECT 1 FROM app.memberships m WHERE m.tenant_id = t AND m.user_id = p_user) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;
  RETURN t;
END $$;

-- 已有函数的主人是 tradvoy_auth：以下用超级用户替换 / 新建，最后统一改归 tradvoy_auth。
RESET ROLE;
DROP FUNCTION app.sessions_revoke_user(uuid, text);

-- 本人全局登出（改密码后用）：撤销自己所有会话，可保留当前这一个。
CREATE FUNCTION app.sessions_revoke_self(p_keep_token_hash text DEFAULT NULL) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n int; u uuid := app.require_user();
BEGIN
  UPDATE app.sessions SET revoked_at = now() WHERE user_id = u AND revoked_at IS NULL AND token_hash IS DISTINCT FROM p_keep_token_hash;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- 管理员撤销本公司成员的会话：只动 tenant_id 是本公司的会话。
CREATE FUNCTION app.sessions_revoke_member(p_user uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n int; t uuid := app.require_admin_over(p_user);
BEGIN
  UPDATE app.sessions SET revoked_at = now() WHERE user_id = p_user AND tenant_id = t AND revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- 设密码：本人改自己的；或管理员重置只属于本公司的成员。
CREATE OR REPLACE FUNCTION app.auth_set_password(p_user uuid, p_hash text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u uuid := app.require_user(); t uuid;
BEGIN
  IF p_user IS NULL OR p_hash IS NULL THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
  IF p_user IS DISTINCT FROM u THEN
    t := app.require_admin_over(p_user);
    -- 账号是全平台共用的：还属于别家公司的人，本公司管理员不能替他改密码（否则能接管他在别家的账号）。
    IF EXISTS (SELECT 1 FROM app.memberships m WHERE m.user_id = p_user AND m.tenant_id <> t) THEN
      RAISE EXCEPTION 'MEMBER_IN_OTHER_COMPANY' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  UPDATE app.users SET password_hash = p_hash, password_changed_at = now() WHERE id = p_user;
END $$;

CREATE OR REPLACE FUNCTION app.member_create(p_email text, p_name text, p_username text, p_hash text, p_role uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u uuid; t uuid := app.tenant_id(); me uuid := app.require_user();
BEGIN
  IF t IS NULL OR NOT app.is_admin(t, me) THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM app.users x WHERE x.email = p_email::citext) THEN RAISE EXCEPTION 'EMAIL_TAKEN' USING ERRCODE = 'P0001'; END IF;
  IF p_username IS NOT NULL AND EXISTS (SELECT 1 FROM app.users x WHERE x.username = p_username::citext) THEN RAISE EXCEPTION 'USERNAME_TAKEN' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO app.users (email, username, name, password_hash, password_changed_at) VALUES (p_email, p_username, p_name, p_hash, now()) RETURNING id INTO u;
  INSERT INTO app.memberships (tenant_id, user_id, role_id) VALUES (t, u, p_role);
  RETURN u;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.prosecdef LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tradvoy_auth', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM tradvoy_app', f);
  END LOOP;
  -- 应用账号能直接调用的特权函数（白名单）。其余只能在这些函数内部用。
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.prosecdef AND p.proname IN (
             'auth_lookup', 'auth_password_of', 'auth_set_password', 'session_open', 'session_resolve', 'session_switch', 'session_close',
             'sessions_revoke_self', 'sessions_revoke_member', 'member_create', 'invitation_peek', 'invitation_accept', 'my_tenants',
             'api_key_resolve', 'platform_provision_tenant', 'platform_list_tenants', 'platform_set_tenant_status') LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tradvoy_app', f);
  END LOOP;
END $$;
