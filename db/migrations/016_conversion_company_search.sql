-- 候选匹配仍在 app.companies 及原有 RLS 上；函数仅规范化传入的文本。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.conversion_name(p_name text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT lower(translate(p_name, U&'\0009\000a\000b\000c\000d\0020\00a0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200a\2028\2029\202f\205f\3000\feff.,，。', ''))
$$;
REVOKE ALL ON FUNCTION app.conversion_name(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.conversion_name(text) TO tradvoy_app;

-- 单次派生并随名称更新；候选读取不对每一行重新做字符串替换。
ALTER TABLE app.companies ADD COLUMN conversion_name_key text GENERATED ALWAYS AS (app.conversion_name(name)) STORED;

CREATE INDEX companies_conversion_name_trgm ON app.companies USING gin (conversion_name_key gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX companies_conversion_name_equal ON app.companies (tenant_id, conversion_name_key) WHERE deleted_at IS NULL;
CREATE INDEX companies_conversion_website_trgm ON app.companies USING gin (lower(coalesce(website, '')) gin_trgm_ops) WHERE deleted_at IS NULL;
-- 同线索规则使用摘要索引预筛；邮箱是否一致仍由 citext 最终比较。
ALTER TABLE app.contacts ADD COLUMN conversion_email_key bytea
  GENERATED ALWAYS AS (app.lead_rule_email_key(email::text)) STORED;
CREATE INDEX contacts_conversion_email_key ON app.contacts (tenant_id, conversion_email_key)
  WHERE deleted_at IS NULL AND conversion_email_key IS NOT NULL;
RESET ROLE;
