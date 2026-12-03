-- 密码代重置和邀请接受对同一账号串行，锁后重新核对授权。
CREATE OR REPLACE FUNCTION app.auth_set_password(p_user uuid, p_hash text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE u uuid := app.require_user(); t uuid;
BEGIN
  IF p_user IS NULL OR p_hash IS NULL THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
  IF p_user IS DISTINCT FROM u THEN
    -- 固定快照看不到等待期间提交的新成员关系；代重置在这种事务里安全拒绝。
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001';
    END IF;
    -- 先限制锁的范围：未经授权的调用不应锁其他公司的用户。
    PERFORM app.require_admin_over(p_user);
    PERFORM 1 FROM app.users x WHERE x.id = p_user FOR NO KEY UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = 'P0001'; END IF;
    -- 独立语句：等待前一笔邀请事务后，READ COMMITTED 能看到已经提交的成员关系。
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
