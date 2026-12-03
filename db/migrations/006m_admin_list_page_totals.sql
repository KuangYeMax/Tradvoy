-- 平台公司空页也返回过滤后的总数，不授予新的账号或函数权限。
RESET ROLE;
CREATE OR REPLACE FUNCTION app.platform_list_tenants(p_q text, p_status text, p_limit int, p_offset int) RETURNS TABLE (
  id uuid, no int, name text, status text, default_locale text, time_zone text, currency text, created_at timestamptz,
  member_count int, first_admin_email text, pending_admin_email text, total int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE q text := nullif(btrim(coalesce(p_q, '')), '');
BEGIN
  PERFORM app.require_platform_admin();
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 OR p_offset IS NULL OR p_offset < 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED' USING ERRCODE = 'P0001';
  END IF;
  RETURN QUERY
  WITH page AS (
    -- 按编号走唯一索引取一页；搜索走名称三元组索引
    SELECT x.* FROM app.tenants x
    WHERE (p_status IS NULL OR x.status = p_status)
      AND (q IS NULL OR x.name ILIKE '%' || q || '%' OR x.no::text = q)
    ORDER BY x.no LIMIT p_limit OFFSET p_offset
  ), mc AS (
    SELECT m.tenant_id, count(*)::int AS n FROM app.memberships m
    WHERE m.tenant_id IN (SELECT page.id FROM page) AND m.status = 'active' GROUP BY m.tenant_id
  ), fa AS (
    SELECT DISTINCT ON (m.tenant_id) m.tenant_id, u.email::text AS email
    FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id JOIN app.users u ON u.id = m.user_id
    WHERE m.tenant_id IN (SELECT page.id FROM page) AND r.key = 'admin' ORDER BY m.tenant_id, m.created_at
  ), pa AS (
    SELECT DISTINCT ON (i.tenant_id) i.tenant_id, i.email::text AS email
    FROM app.invitations i JOIN app.roles r ON r.tenant_id = i.tenant_id AND r.id = i.role_id
    WHERE i.tenant_id IN (SELECT page.id FROM page) AND r.key = 'admin' AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    ORDER BY i.tenant_id, i.created_at DESC
  ), totals AS (
    SELECT count(*)::int AS n FROM app.tenants x
    WHERE (p_status IS NULL OR x.status = p_status) AND (q IS NULL OR x.name ILIKE '%' || q || '%' OR x.no::text = q)
  )
  SELECT p.id, p.no, p.name, p.status, p.default_locale, p.time_zone, p.currency, p.created_at,
         coalesce(mc.n, 0), fa.email, pa.email, totals.n
  FROM totals LEFT JOIN page p ON true
  LEFT JOIN mc ON mc.tenant_id = p.id LEFT JOIN fa ON fa.tenant_id = p.id LEFT JOIN pa ON pa.tenant_id = p.id
  ORDER BY p.no;
END $$;

-- 成员按加入时间分页时，同一个时间戳用用户 ID 打破并列。
SET ROLE tradvoy_owner;
CREATE INDEX memberships_tenant_joined_page ON app.memberships (tenant_id, created_at, user_id);
