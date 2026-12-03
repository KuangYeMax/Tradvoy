-- 补齐一字与两字的派生索引。保持公司隔离的原键与同步触发器、不改历史字段。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.short_search_grams(p_value text) RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT DISTINCT substr(value, pos, size)
  FROM (SELECT lower(p_value) AS value) AS s
  CROSS JOIN generate_series(1,2) AS size
  CROSS JOIN LATERAL generate_series(1,char_length(value)-size+1) AS pos
  WHERE substr(value,pos,size) !~ '^[[:space:]]*$'
$$;
REVOKE ALL ON FUNCTION app.short_search_grams(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.short_search_grams(text) TO tradvoy_app;

CREATE FUNCTION app.lead_short_lookup_grams(p_name text,p_email text,p_phone text,p_company text,p_website text,p_linkedin text)
RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT DISTINCT g.gram
  FROM unnest(ARRAY[p_name,p_email,p_phone,p_company,p_website,p_linkedin]) AS f(value)
  CROSS JOIN LATERAL app.short_search_grams(f.value) AS g
$$;
REVOKE ALL ON FUNCTION app.lead_short_lookup_grams(text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lead_short_lookup_grams(text,text,text,text,text,text) TO tradvoy_app;

CREATE OR REPLACE FUNCTION app.lead_lookup_grams(p_name text,p_email text,p_phone text,p_company text,p_website text,p_linkedin text)
RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT g.gram FROM app.contact_lookup_grams(p_name,p_email,p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_company) g
  UNION SELECT g.gram FROM app.name_grams(p_website) g
  UNION SELECT g.gram FROM app.name_grams(p_linkedin) g
  UNION SELECT g.gram FROM app.lead_short_lookup_grams(p_name,p_email,p_phone,p_company,p_website,p_linkedin) g
$$;

RESET ROLE;
INSERT INTO app.leads_lookup_grams(tenant_id, record_id, gram)
SELECT r.tenant_id,r.id,g.gram FROM app.leads r
CROSS JOIN LATERAL app.lead_short_lookup_grams(r.name,r.email::text,r.phone,r.company,r.website,r.linkedin) g
WHERE r.deleted_at IS NULL
ON CONFLICT DO NOTHING;
