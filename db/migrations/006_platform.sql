-- 006 平台管理员：开通 / 停用公司、看公司列表（只看概况，看不到业务数据）。
SET ROLE tradvoy_owner;

CREATE FUNCTION app.require_platform_admin() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT coalesce((SELECT u.is_platform_admin FROM app.users u WHERE u.id = app.user_id()), false) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;
END $$;

-- 开通公司：建公司、复制出厂默认（角色、选项），给第一个管理员发邀请（令牌摘要由应用算好传入）。
CREATE FUNCTION app.platform_provision_tenant(p_name text, p_locale text, p_time_zone text, p_currency text, p_admin_email text, p_token_hash text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid;
BEGIN
  PERFORM app.require_platform_admin();
  INSERT INTO app.tenants (name, default_locale, time_zone, currency) VALUES (btrim(p_name), p_locale, p_time_zone, p_currency) RETURNING id INTO t;
  PERFORM app.seed_tenant_defaults(t);
  INSERT INTO app.invitations (tenant_id, email, role_id, token_hash, invited_by, expires_at)
  SELECT t, p_admin_email, r.id, p_token_hash, app.user_id(), now() + interval '7 days' FROM app.roles r WHERE r.tenant_id = t AND r.key = 'admin';
  RETURN t;
END $$;

CREATE FUNCTION app.platform_list_tenants() RETURNS TABLE (
  id uuid, no int, name text, status text, default_locale text, time_zone text, currency text, created_at timestamptz,
  member_count int, first_admin_email text, pending_admin_email text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM app.require_platform_admin();
  RETURN QUERY
  SELECT x.id, x.no, x.name, x.status, x.default_locale, x.time_zone, x.currency, x.created_at,
    (SELECT count(*)::int FROM app.memberships m WHERE m.tenant_id = x.id AND m.status = 'active'),
    (SELECT u.email::text FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id JOIN app.users u ON u.id = m.user_id
       WHERE m.tenant_id = x.id AND r.key = 'admin' ORDER BY m.created_at LIMIT 1),
    (SELECT i.email::text FROM app.invitations i JOIN app.roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
       WHERE i.tenant_id = x.id AND r.key = 'admin' AND i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT 1)
  FROM app.tenants x ORDER BY x.no;
END $$;

CREATE FUNCTION app.platform_set_tenant_status(p_tenant uuid, p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  PERFORM app.require_platform_admin();
  UPDATE app.tenants SET status = p_status WHERE id = p_tenant;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
END $$;

-- 特权函数统一改归 tradvoy_auth（能绕过行级安全），应用账号只能执行。
RESET ROLE;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app TO tradvoy_auth;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA app TO tradvoy_auth;
DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.prosecdef LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tradvoy_auth', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tradvoy_app', f);
  END LOOP;
END $$;
