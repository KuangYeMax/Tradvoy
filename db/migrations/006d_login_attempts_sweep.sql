-- 006d 登录计数的过期清理移出请求路径（PR #2 复审 2）：登录时不再顺手删；
-- 改由服务进程后台定时调 login_attempts_sweep，按 window_start 索引取一批（有上限）删，并发清理互不阻塞（SKIP LOCKED）。
SET ROLE tradvoy_owner;
CREATE INDEX login_attempts_window ON app.login_attempts (window_start);
RESET ROLE;

-- 占额度：同 006c，只是去掉了随机清理。
CREATE OR REPLACE FUNCTION app.login_attempt_reserve(p_keys text[], p_max int[], p_window_secs int[]) RETURNS int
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
      wait := greatest(wait, least(p_window_secs[i], ceil(extract(epoch FROM r.window_start + make_interval(secs => p_window_secs[i]) - now()))::int), 1);
    END IF;
  END LOOP;
  RETURN wait;
END $$;

-- 后台清理：删一批（最多 p_limit 行）窗口开始早于 p_older_secs 秒前的计数，走 login_attempts_window 索引；返回删了几行。
CREATE FUNCTION app.login_attempts_sweep(p_older_secs int, p_limit int) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n int;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 10000 OR p_older_secs IS NULL OR p_older_secs < 900 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED' USING ERRCODE = 'P0001';
  END IF;
  DELETE FROM app.login_attempts WHERE key IN (
    SELECT key FROM app.login_attempts WHERE window_start < now() - make_interval(secs => p_older_secs)
    ORDER BY window_start LIMIT p_limit FOR UPDATE SKIP LOCKED);
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'app' AND p.proname IN ('login_attempt_reserve', 'login_attempts_sweep') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tradvoy_auth', f);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO tradvoy_app', f);
  END LOOP;
END $$;
