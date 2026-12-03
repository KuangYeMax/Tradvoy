-- RLS 下按折叠邮箱的定长摘要取候选；原始 citext 比较继续负责最终判定。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.lead_rule_email_key(v text) RETURNS bytea
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT sha256(convert_to(lower(v COLLATE "default"), 'UTF8'))
$$;
REVOKE ALL ON FUNCTION app.lead_rule_email_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lead_rule_email_key(text) TO tradvoy_app;

ALTER TABLE app.leads ADD COLUMN rule_email_key bytea
  GENERATED ALWAYS AS (app.lead_rule_email_key(email::text)) STORED,
  ADD COLUMN rule_city_present boolean GENERATED ALWAYS AS (city IS NOT NULL AND city <> '') STORED;
CREATE INDEX leads_rule_email_key ON app.leads (tenant_id, rule_email_key) INCLUDE (id)
  WHERE deleted_at IS NULL AND rule_email_key IS NOT NULL;
CREATE INDEX leads_rule_recent ON app.leads (tenant_id, updated_at DESC, id DESC)
  INCLUDE (source, country, rule_city_present) WHERE deleted_at IS NULL;
