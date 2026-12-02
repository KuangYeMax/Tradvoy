-- 登录过的设备（个人设置 → 账号与安全，A-06）：会话记浏览器和 IP；本人可看、可退出单个或其他全部设备。
-- sessions 表应用账号仍然完全不可见，全部经下面的定义者函数。
ALTER TABLE app.sessions ADD COLUMN user_agent text CHECK (length(user_agent) <= 400), ADD COLUMN ip inet;

DROP FUNCTION app.session_open(uuid, text, int);
CREATE FUNCTION app.session_open(p_user uuid, p_token_hash text, p_ttl_seconds int, p_user_agent text, p_ip inet)
RETURNS TABLE (tenant_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid;
BEGIN
  SELECT m.tenant_id INTO t FROM app.memberships m JOIN app.tenants x ON x.id = m.tenant_id
  WHERE m.user_id = p_user AND m.status = 'active' AND x.status = 'active'
  ORDER BY (SELECT max(s.last_seen_at) FROM app.sessions s WHERE s.user_id = p_user AND s.tenant_id = m.tenant_id) DESC NULLS LAST, m.created_at
  LIMIT 1;
  IF t IS NULL AND NOT (SELECT u.is_platform_admin FROM app.users u WHERE u.id = p_user) THEN
    RAISE EXCEPTION 'AUTH_NO_ACTIVE_COMPANY' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO app.sessions (token_hash, user_id, tenant_id, expires_at, user_agent, ip)
  VALUES (p_token_hash, p_user, t, now() + make_interval(secs => p_ttl_seconds), left(p_user_agent, 400), p_ip);
  RETURN QUERY SELECT t;
END $$;

-- 本人（app.user_id()，事务里设的当前用户）的有效会话，按最近活跃倒序；current 标出发起请求的这一个。
CREATE FUNCTION app.sessions_of_user(p_current_hash text)
RETURNS TABLE (id uuid, user_agent text, ip text, created_at timestamptz, last_seen_at timestamptz, current boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT s.id, s.user_agent, host(s.ip), s.created_at, s.last_seen_at, s.token_hash = p_current_hash
  FROM app.sessions s
  WHERE s.user_id = app.user_id() AND s.revoked_at IS NULL AND s.expires_at > now()
  ORDER BY s.token_hash = p_current_hash DESC, s.last_seen_at DESC
  LIMIT 200
$$;

-- 退出本人的某一个会话（不能借此退出别人的）。
CREATE FUNCTION app.session_revoke_own(p_id uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n int;
BEGIN
  UPDATE app.sessions SET revoked_at = now() WHERE id = p_id AND user_id = app.user_id() AND revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.prosecdef AND p.proname IN ('session_open', 'sessions_of_user', 'session_revoke_own') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tradvoy_auth', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tradvoy_app', f);
  END LOOP;
END $$;
