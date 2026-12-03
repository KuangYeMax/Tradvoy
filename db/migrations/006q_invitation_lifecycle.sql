-- 邀请的签发、重发、接受和移出成员先取同一公司的事务锁，再改邀请或成员。
CREATE FUNCTION app.invitation_lifecycle_lock(p_tenant uuid) RETURNS void
LANGUAGE sql SET search_path = pg_catalog, public AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('tradvoy:invitation:' || p_tenant::text, 0))
$$;
REVOKE ALL ON FUNCTION app.invitation_lifecycle_lock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_lifecycle_lock(uuid) TO tradvoy_app, tradvoy_auth;

CREATE INDEX invitations_pending_email ON app.invitations(tenant_id, email)
WHERE accepted_at IS NULL AND revoked_at IS NULL;

-- 已有移出审计：只作废移出之前发出的未完成邀请，保留之后重新授权的链接和历史。
UPDATE app.invitations i SET revoked_at = now()
FROM app.users u
WHERE i.email = u.email AND i.accepted_at IS NULL AND i.revoked_at IS NULL
  AND EXISTS (
    SELECT FROM app.audit_log a WHERE a.tenant_id = i.tenant_id AND a.object = 'members'
      AND a.record_id = u.id AND a.action = 'member.remove' AND a.at >= i.created_at
  );

CREATE FUNCTION app.invitation_can_recover(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT NOT EXISTS (SELECT FROM app.memberships m JOIN app.tenants t ON t.id = m.tenant_id
    WHERE m.user_id = p_user AND m.status = 'active' AND t.status = 'active')
$$;
REVOKE ALL ON FUNCTION app.invitation_can_recover(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_can_recover(uuid) TO tradvoy_auth;

DROP FUNCTION app.invitation_peek(text);
CREATE FUNCTION app.invitation_peek(p_token_hash text)
RETURNS TABLE (tenant_name text, email text, role_key text, has_account boolean, requires_existing_password boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT t.name, i.email::text, r.key, u.id IS NOT NULL,
    u.id IS NOT NULL AND NOT u.is_platform_admin AND app.invitation_can_recover(u.id)
  FROM app.invitations i JOIN app.tenants t ON t.id = i.tenant_id
    JOIN app.roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
    LEFT JOIN app.users u ON u.email = i.email
  WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    AND i.expires_at > now() AND t.status = 'active'
$$;
ALTER FUNCTION app.invitation_peek(text) OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.invitation_peek(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_peek(text) TO tradvoy_app;

-- 仅服务端校验原密码；查找只认令牌对应邮箱，不从请求接收邮箱，摘要不出 HTTP。
CREATE FUNCTION app.invitation_recovery_lookup(p_token_hash text)
RETURNS TABLE (email text, password_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT i.email::text, u.password_hash
  FROM app.invitations i JOIN app.tenants t ON t.id = i.tenant_id JOIN app.users u ON u.email = i.email
  WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    AND i.expires_at > now() AND t.status = 'active'
    AND NOT u.is_platform_admin AND app.invitation_can_recover(u.id)
$$;
ALTER FUNCTION app.invitation_recovery_lookup(text) OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.invitation_recovery_lookup(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_recovery_lookup(text) TO tradvoy_app;

-- 先按有效令牌定位公司，取生命周期锁。直到拿锁后重新读取邀请，才允许继续。
CREATE FUNCTION app.invitation_lock_for_accept(p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid;
BEGIN
  SELECT i.tenant_id INTO t FROM app.invitations i
    WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > clock_timestamp();
  IF t IS NULL THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;
  PERFORM app.invitation_lifecycle_lock(t);
END $$;
ALTER FUNCTION app.invitation_lock_for_accept(text) OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.invitation_lock_for_accept(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_lock_for_accept(text) TO tradvoy_app;

DROP FUNCTION app.invitation_accept(text, text, text);
CREATE FUNCTION app.invitation_accept(
  p_token_hash text, p_name text, p_hash text, p_verified_hash text, p_session_hash text, p_ttl_seconds int
) RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE i app.invitations; u app.users;
BEGIN
  PERFORM app.invitation_lock_for_accept(p_token_hash);
  SELECT * INTO i FROM app.invitations x WHERE x.token_hash = p_token_hash
    AND x.accepted_at IS NULL AND x.revoked_at IS NULL AND x.expires_at > clock_timestamp() FOR UPDATE;
  IF i.id IS NULL THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;
  -- 状态更新与 FOR SHARE 互斥；保持到成员、邀请、会话一起提交。
  PERFORM 1 FROM app.tenants t WHERE t.id = i.tenant_id AND t.status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;

  -- 同一账号跨公司并行接受时也串行，并在原密码校验后重查摘要及资格。
  SELECT * INTO u FROM app.users x WHERE x.email = i.email FOR NO KEY UPDATE;
  IF u.id IS NULL THEN
    IF p_hash IS NULL OR coalesce(btrim(p_name), '') = '' THEN RAISE EXCEPTION 'INVITATION_NEEDS_PROFILE' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO app.users (email, name, password_hash, password_changed_at)
      VALUES (i.email, btrim(p_name), p_hash, now()) RETURNING * INTO u;
  ELSIF u.id IS DISTINCT FROM app.user_id() THEN
    IF app.user_id() IS NOT NULL OR p_verified_hash IS NULL OR u.is_platform_admin OR NOT app.invitation_can_recover(u.id) THEN
      RAISE EXCEPTION 'INVITATION_LOGIN_FIRST' USING ERRCODE = 'P0001';
    END IF;
    IF u.password_hash IS DISTINCT FROM p_verified_hash THEN
      RAISE EXCEPTION 'AUTH_WRONG_PASSWORD' USING ERRCODE = 'P0001';
    END IF;
  END IF;

  INSERT INTO app.memberships (tenant_id, user_id, role_id) VALUES (i.tenant_id, u.id, i.role_id)
    ON CONFLICT ON CONSTRAINT memberships_pkey DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'ALREADY_MEMBER' USING ERRCODE = 'P0001'; END IF;
  UPDATE app.invitations SET accepted_at = now() WHERE id = i.id;
  UPDATE app.invitations x SET revoked_at = now()
    WHERE x.tenant_id = i.tenant_id AND x.email = i.email AND x.accepted_at IS NULL AND x.revoked_at IS NULL;
  IF p_session_hash IS NOT NULL THEN
    INSERT INTO app.sessions (token_hash, user_id, tenant_id, expires_at)
      VALUES (p_session_hash, u.id, i.tenant_id, now() + make_interval(secs => p_ttl_seconds));
  END IF;
  RETURN QUERY SELECT u.id, i.tenant_id;
END $$;
ALTER FUNCTION app.invitation_accept(text, text, text, text, text, int) OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.invitation_accept(text, text, text, text, text, int) FROM PUBLIC;
-- 外部应用角色调用，业务仍通过已验证的原密码和受邀身份执行业务函数。
GRANT EXECUTE ON FUNCTION app.invitation_accept(text, text, text, text, text, int) TO tradvoy_app;
