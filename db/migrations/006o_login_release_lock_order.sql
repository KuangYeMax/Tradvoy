-- 与占额度时相同，先锁 IP 再锁账号；不改变计数规则。
CREATE OR REPLACE FUNCTION app.login_attempt_release(p_ip_key text, p_id_key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE app.login_attempts SET n = greatest(n - 1, 0) WHERE key = p_ip_key;
  DELETE FROM app.login_attempts WHERE key = p_id_key;
END $$;
