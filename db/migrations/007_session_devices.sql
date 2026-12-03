-- 登录过的设备（个人设置 → 账号与安全，A-06）：会话记浏览器和 IP；本人可看、可退出单个或其他全部设备。
-- sessions 表应用账号仍然完全不可见，全部经下面的定义者函数。
ALTER TABLE app.sessions ADD COLUMN user_agent text CHECK (length(user_agent) <= 400), ADD COLUMN ip inet;

-- 复用主线会话创建逻辑，不在设备功能里复制或重定义登录策略。
CREATE FUNCTION app.session_open(p_user uuid, p_token_hash text, p_ttl_seconds int, p_user_agent text, p_ip inet)
RETURNS TABLE (tenant_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid;
BEGIN
  SELECT x.tenant_id INTO t FROM app.session_open(p_user, p_token_hash, p_ttl_seconds) x;
  UPDATE app.sessions s SET user_agent = left(p_user_agent, 400), ip = p_ip WHERE s.token_hash = p_token_hash AND s.user_id = p_user;
  RETURN QUERY SELECT t;
END $$;

-- 仅给本次邀请新建的会话记设备；与接受、成员及会话写入一起提交。
CREATE FUNCTION app.invitation_accept(
  p_token_hash text, p_name text, p_hash text, p_verified_hash text, p_session_hash text, p_ttl_seconds int, p_user_agent text, p_ip inet
) RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE joined_user uuid; joined_tenant uuid;
BEGIN
  SELECT x.user_id, x.tenant_id INTO joined_user, joined_tenant
    FROM app.invitation_accept(p_token_hash, p_name, p_hash, p_verified_hash, p_session_hash, p_ttl_seconds) x;
  IF p_session_hash IS NOT NULL THEN
    UPDATE app.sessions s SET user_agent = left(p_user_agent, 400), ip = p_ip
      WHERE s.token_hash = p_session_hash AND s.user_id = joined_user AND s.tenant_id = joined_tenant;
  END IF;
  RETURN QUERY SELECT joined_user, joined_tenant;
END $$;
ALTER FUNCTION app.invitation_accept(text, text, text, text, text, int, text, inet) OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.invitation_accept(text, text, text, text, text, int, text, inet) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_accept(text, text, text, text, text, int, text, inet) TO tradvoy_app;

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
