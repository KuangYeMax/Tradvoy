-- 邀请只创建成员关系；已有成员的角色和状态只能由成员管理流程变更。
CREATE OR REPLACE FUNCTION app.invitation_accept(p_token_hash text, p_name text, p_hash text) RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE i app.invitations; u uuid;
BEGIN
  SELECT * INTO i FROM app.invitations x WHERE x.token_hash = p_token_hash AND x.accepted_at IS NULL AND x.revoked_at IS NULL AND x.expires_at > now() FOR UPDATE;
  IF i.id IS NULL THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;
  -- 状态更新与 FOR SHARE 互斥。锁到事务结束；并行接受不同邀请仍可共享此锁。
  PERFORM 1 FROM app.tenants t WHERE t.id = i.tenant_id AND t.status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT x.id INTO u FROM app.users x WHERE x.email = i.email;
  IF u IS NULL THEN
    IF p_hash IS NULL OR coalesce(btrim(p_name), '') = '' THEN RAISE EXCEPTION 'INVITATION_NEEDS_PROFILE' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO app.users (email, name, password_hash, password_changed_at) VALUES (i.email, btrim(p_name), p_hash, now()) RETURNING id INTO u;
  ELSIF u IS DISTINCT FROM app.user_id() THEN
    RAISE EXCEPTION 'INVITATION_LOGIN_FIRST' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO app.memberships (tenant_id, user_id, role_id) VALUES (i.tenant_id, u, i.role_id)
  ON CONFLICT ON CONSTRAINT memberships_pkey DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'ALREADY_MEMBER' USING ERRCODE = 'P0001'; END IF;
  UPDATE app.invitations SET accepted_at = now() WHERE id = i.id;
  RETURN QUERY SELECT u, i.tenant_id;
END $$;
