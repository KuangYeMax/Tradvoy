-- 006c 登录限流改用数据库共享计数（PR #2 复审 2）：多实例部署时各实例看到同一份计数；
-- 每次登录在校验密码之前先原子地占一次额度（INSERT … ON CONFLICT DO UPDATE 一条语句完成），并发请求也不会超额。
-- 键是 IP / 账号的 SHA-256 摘要（不存明文）；应用账号看不到这张表，只能调下面两个函数。
SET ROLE tradvoy_owner;

CREATE TABLE app.login_attempts (
  key text PRIMARY KEY CHECK (length(key) <= 80),
  window_start timestamptz NOT NULL,
  n int NOT NULL
);
ALTER TABLE app.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.login_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY login_attempts_none ON app.login_attempts USING (false);
REVOKE ALL ON app.login_attempts FROM tradvoy_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.login_attempts TO tradvoy_auth;

-- 占额度：每个键在自己的固定窗口里计数，n 超过上限就返回需要等待的秒数（> 0 表示拒绝）；都没超返回 0。
-- 被拒的这次也计入（计数封顶在上限 + 1，不会无限增长）。顺带清理一小时前就过期的键。
CREATE FUNCTION app.login_attempt_reserve(p_keys text[], p_max int[], p_window_secs int[]) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE i int; r record; wait int := 0;
BEGIN
  IF array_length(p_keys, 1) IS NULL OR array_length(p_keys, 1) > 4 THEN RAISE EXCEPTION 'VALIDATION_FAILED' USING ERRCODE = 'P0001'; END IF;
  FOR i IN 1 .. array_length(p_keys, 1) LOOP
    INSERT INTO app.login_attempts AS a (key, window_start, n) VALUES (p_keys[i], now(), 1)
    ON CONFLICT (key) DO UPDATE SET
      window_start = CASE WHEN a.window_start <= now() - make_interval(secs => p_window_secs[i]) THEN now() ELSE a.window_start END,
      n = CASE WHEN a.window_start <= now() - make_interval(secs => p_window_secs[i]) THEN 1 ELSE least(a.n + 1, p_max[i] + 1) END
    RETURNING a.n, a.window_start INTO r;
    IF r.n > p_max[i] THEN
      -- now() 是事务开始时间，可能早于别的事务刚写下的 window_start，所以夹在 [1, 窗口长度] 里
      wait := greatest(wait, least(p_window_secs[i], ceil(extract(epoch FROM r.window_start + make_interval(secs => p_window_secs[i]) - now()))::int), 1);
    END IF;
  END LOOP;
  IF random() < 0.01 THEN DELETE FROM app.login_attempts WHERE window_start < now() - interval '1 hour'; END IF;
  RETURN wait;
END $$;

-- 登录成功：账号计数清零，IP 退回这一次占用（成功的登录不算进 IP 的失败额度）。
CREATE FUNCTION app.login_attempt_release(p_ip_key text, p_id_key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM app.login_attempts WHERE key = p_id_key;
  UPDATE app.login_attempts SET n = greatest(n - 1, 0) WHERE key = p_ip_key;
END $$;

-- 改函数主人要以超级用户执行
RESET ROLE;
DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.proname IN ('login_attempt_reserve', 'login_attempt_release') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tradvoy_auth', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tradvoy_app', f);
  END LOOP;
END $$;
