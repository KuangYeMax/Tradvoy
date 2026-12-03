-- 只为有效邀请返回目标公司的口令规则，不返回整份设置或调用者指定的公司。
CREATE FUNCTION app.invitation_registration_policy(p_token_hash text)
RETURNS TABLE (policy jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE invited app.invitations;
BEGIN
  SELECT * INTO invited FROM app.invitations i
  WHERE i.token_hash = p_token_hash AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()
  FOR UPDATE;
  IF invited.id IS NULL THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;

  -- 与接受邀请按同一顺序加锁；状态、规则和邀请在本事务提交前不能变化。
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'minLength', t.settings #> '{passwordPolicy,minLength}',
    'requireLetterAndDigit', t.settings #> '{passwordPolicy,requireLetterAndDigit}'
  )) INTO policy FROM app.tenants t
  WHERE t.id = invited.tenant_id AND t.status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'INVITATION_INVALID' USING ERRCODE = 'P0001'; END IF;

  -- 已有账号的认证由 invitation_accept 负责，不用邀请改已有密码。
  IF EXISTS (SELECT 1 FROM app.users u WHERE u.email = invited.email) THEN RETURN; END IF;
  RETURN NEXT;
END $$;

ALTER FUNCTION app.invitation_registration_policy(text) OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.invitation_registration_policy(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.invitation_registration_policy(text) TO tradvoy_app;
