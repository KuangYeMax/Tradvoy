-- 005 登录、会话、邀请、开通公司：跨公司的特权读写只走这里的 SECURITY DEFINER 函数（主人 tradvoy_auth，可绕过行级安全），
-- 函数自己校验调用人（app.user_id()）和参数；应用账号只有 EXECUTE。
SET ROLE tradvoy_owner;

CREATE FUNCTION app.is_admin(p_tenant uuid, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (SELECT 1 FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
                 WHERE m.tenant_id = p_tenant AND m.user_id = p_user AND m.status = 'active' AND r.key = 'admin')
$$;

-- 每家公司至少留一个启用的管理员（P-04）。
CREATE FUNCTION app.keep_last_admin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid := OLD.tenant_id;
BEGIN
  IF EXISTS (SELECT 1 FROM app.roles r WHERE r.tenant_id = t AND r.id = OLD.role_id AND r.key = 'admin') AND OLD.status = 'active'
     AND NOT EXISTS (SELECT 1 FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
                     WHERE m.tenant_id = t AND m.status = 'active' AND r.key = 'admin') THEN
    RAISE EXCEPTION 'LAST_ADMIN' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER keep_last_admin AFTER UPDATE OR DELETE ON app.memberships FOR EACH ROW EXECUTE FUNCTION app.keep_last_admin();

CREATE FUNCTION app.auth_lookup(p_identifier text) RETURNS TABLE (user_id uuid, password_hash text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT u.id, u.password_hash FROM app.users u
  WHERE u.email = p_identifier::citext OR u.username = p_identifier::citext LIMIT 1
$$;

CREATE FUNCTION app.auth_password_of(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT u.password_hash FROM app.users u WHERE u.id = p_user AND p_user = app.user_id()
$$;

-- 能登进去的公司：成员启用且公司启用。平台管理员没有公司也能登录（只进平台页）。
CREATE FUNCTION app.session_open(p_user uuid, p_token_hash text, p_ttl_seconds int) RETURNS TABLE (tenant_id uuid) LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid;
BEGIN
  SELECT m.tenant_id INTO t FROM app.memberships m JOIN app.tenants x ON x.id = m.tenant_id
  WHERE m.user_id = p_user AND m.status = 'active' AND x.status = 'active'
  ORDER BY (SELECT max(s.last_seen_at) FROM app.sessions s WHERE s.user_id = p_user AND s.tenant_id = m.tenant_id) DESC NULLS LAST, m.created_at
  LIMIT 1;
  IF t IS NULL AND NOT (SELECT u.is_platform_admin FROM app.users u WHERE u.id = p_user) THEN
    RAISE EXCEPTION 'AUTH_NO_ACTIVE_COMPANY' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO app.sessions (token_hash, user_id, tenant_id, expires_at) VALUES (p_token_hash, p_user, t, now() + make_interval(secs => p_ttl_seconds));
  RETURN QUERY SELECT t;
END $$;

CREATE FUNCTION app.session_resolve(p_token_hash text)
RETURNS TABLE (user_id uuid, tenant_id uuid, role_id uuid, role_key text, permissions jsonb, is_platform_admin boolean, locale text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  -- 最后活跃时间最多一分钟写一次，免得每个请求都写库。
  UPDATE app.sessions s SET last_seen_at = now() WHERE s.token_hash = p_token_hash AND s.last_seen_at < now() - interval '1 minute' AND s.revoked_at IS NULL;
  RETURN QUERY
  SELECT s.user_id, m.tenant_id, m.role_id, r.key, r.permissions, u.is_platform_admin, coalesce(u.locale, x.default_locale)
  FROM app.sessions s JOIN app.users u ON u.id = s.user_id
  LEFT JOIN (app.memberships m JOIN app.tenants x ON x.id = m.tenant_id AND x.status = 'active'
             JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id)
    ON m.tenant_id = s.tenant_id AND m.user_id = s.user_id AND m.status = 'active'
  WHERE s.token_hash = p_token_hash AND s.revoked_at IS NULL AND s.expires_at > now()
    AND (m.user_id IS NOT NULL OR u.is_platform_admin);
END $$;

CREATE FUNCTION app.session_switch(p_token_hash text, p_tenant uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE app.sessions s SET tenant_id = p_tenant
  WHERE s.token_hash = p_token_hash AND s.revoked_at IS NULL AND s.user_id = app.user_id()
    AND EXISTS (SELECT 1 FROM app.memberships m JOIN app.tenants x ON x.id = m.tenant_id
                WHERE m.tenant_id = p_tenant AND m.user_id = s.user_id AND m.status = 'active' AND x.status = 'active');
  RETURN FOUND;
END $$;

CREATE FUNCTION app.session_close(p_token_hash text) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE app.sessions SET revoked_at = now() WHERE token_hash = p_token_hash AND revoked_at IS NULL
$$;

-- 让某人现有登录全部失效（A-08）：本人，或当前公司的管理员对本公司成员。
CREATE FUNCTION app.sessions_revoke_user(p_user uuid, p_keep_token_hash text DEFAULT NULL) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n int;
BEGIN
  IF p_user <> app.user_id() AND NOT (app.is_admin(app.tenant_id(), app.user_id())
      AND EXISTS (SELECT 1 FROM app.memberships m WHERE m.tenant_id = app.tenant_id() AND m.user_id = p_user)) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;
  UPDATE app.sessions SET revoked_at = now() WHERE user_id = p_user AND revoked_at IS NULL AND token_hash IS DISTINCT FROM p_keep_token_hash;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- 设密码：本人改自己的；或管理员重置本公司成员的（同时踢下线）。
CREATE FUNCTION app.auth_set_password(p_user uuid, p_hash text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_user <> app.user_id() AND NOT (app.is_admin(app.tenant_id(), app.user_id())
      AND EXISTS (SELECT 1 FROM app.memberships m WHERE m.tenant_id = app.tenant_id() AND m.user_id = p_user)) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;
  -- 账号是全平台共用的：还属于别家公司的人，本公司管理员不能替他改密码（否则能接管他在别家的账号）。
  IF p_user <> app.user_id() AND EXISTS (SELECT 1 FROM app.memberships m WHERE m.user_id = p_user AND m.tenant_id <> app.tenant_id()) THEN
    RAISE EXCEPTION 'MEMBER_IN_OTHER_COMPANY' USING ERRCODE = 'P0001';
  END IF;
  UPDATE app.users SET password_hash = p_hash, password_changed_at = now() WHERE id = p_user;
END $$;

-- 管理员直接建成员（P-02）。邮箱已有账号的不能这样加（那会替别人设密码），改用邀请。
CREATE FUNCTION app.member_create(p_email text, p_name text, p_username text, p_hash text, p_role uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u uuid; t uuid := app.tenant_id();
BEGIN
  IF NOT app.is_admin(t, app.user_id()) THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM app.users x WHERE x.email = p_email::citext) THEN RAISE EXCEPTION 'EMAIL_TAKEN' USING ERRCODE = 'P0001'; END IF;
  IF p_username IS NOT NULL AND EXISTS (SELECT 1 FROM app.users x WHERE x.username = p_username::citext) THEN RAISE EXCEPTION 'USERNAME_TAKEN' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO app.users (email, username, name, password_hash, password_changed_at) VALUES (p_email, p_username, p_name, p_hash, now()) RETURNING id INTO u;
  INSERT INTO app.memberships (tenant_id, user_id, role_id) VALUES (t, u, p_role);
  RETURN u;
END $$;

-- 邀请：按令牌摘要查（公开页用），7 天过期、一次有效。
CREATE FUNCTION app.invitation_peek(p_token_hash text) RETURNS TABLE (tenant_name text, email text, role_key text, has_account boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT x.name, i.email::text, r.key, EXISTS (SELECT 1 FROM app.users u WHERE u.email = i.email)
  FROM app.invitations i JOIN app.tenants x ON x.id = i.tenant_id JOIN app.roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
  WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now() AND x.status = 'active'
$$;

-- 接受邀请：没账号就建（姓名 + 密码）；已有账号的，必须本人已登录（app.user_id() 等于该账号）才加入。
CREATE FUNCTION app.invitation_accept(p_token_hash text, p_name text, p_hash text) RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE i app.invitations; u uuid;
BEGIN
  SELECT * INTO i FROM app.invitations x WHERE x.token_hash = p_token_hash AND x.accepted_at IS NULL AND x.revoked_at IS NULL AND x.expires_at > now() FOR UPDATE;
  IF i.id IS NULL THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT x.id INTO u FROM app.users x WHERE x.email = i.email;
  IF u IS NULL THEN
    IF p_hash IS NULL OR coalesce(btrim(p_name), '') = '' THEN RAISE EXCEPTION 'INVITATION_NEEDS_PROFILE' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO app.users (email, name, password_hash, password_changed_at) VALUES (i.email, btrim(p_name), p_hash, now()) RETURNING id INTO u;
  ELSIF u IS DISTINCT FROM app.user_id() THEN
    RAISE EXCEPTION 'INVITATION_LOGIN_FIRST' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO app.memberships (tenant_id, user_id, role_id) VALUES (i.tenant_id, u, i.role_id)
  ON CONFLICT ON CONSTRAINT memberships_pkey DO UPDATE SET status = 'active', role_id = EXCLUDED.role_id;
  UPDATE app.invitations SET accepted_at = now() WHERE id = i.id;
  RETURN QUERY SELECT u, i.tenant_id;
END $$;

CREATE FUNCTION app.my_tenants() RETURNS TABLE (tenant_id uuid, no int, name text, role_key text, role_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT x.id, x.no, x.name, r.key, r.name FROM app.memberships m
  JOIN app.tenants x ON x.id = m.tenant_id JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
  WHERE m.user_id = app.user_id() AND m.status = 'active' AND x.status = 'active' ORDER BY x.no
$$;

CREATE FUNCTION app.api_key_resolve(p_token_hash text)
RETURNS TABLE (user_id uuid, tenant_id uuid, role_id uuid, role_key text, permissions jsonb, locale text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE app.api_keys k SET last_used_at = now() WHERE k.token_hash = p_token_hash AND (k.last_used_at IS NULL OR k.last_used_at < now() - interval '1 minute');
  RETURN QUERY SELECT k.user_id, k.tenant_id, m.role_id, r.key, r.permissions, coalesce(u.locale, x.default_locale) FROM app.api_keys k
  JOIN app.memberships m ON m.tenant_id = k.tenant_id AND m.user_id = k.user_id AND m.status = 'active'
  JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
  JOIN app.tenants x ON x.id = k.tenant_id AND x.status = 'active'
  JOIN app.users u ON u.id = k.user_id
  WHERE k.token_hash = p_token_hash AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now());
END $$;
