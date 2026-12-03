-- 平台账号不由公司管理员代管口令；本人改密继续走原有校验。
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
  -- 将平台身份作为实际写入条件，防止独立预查和修改之间身份变化。
  UPDATE app.users SET password_hash = p_hash, password_changed_at = now()
    WHERE id = p_user AND (p_user = u OR NOT is_platform_admin);
  IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
END $$;
