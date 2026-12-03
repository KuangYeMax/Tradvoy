-- 线索单值筛选候选。索引只存定长摘要；最终仍用原 JSONB 条件判断。
SET ROLE tradvoy_owner;
CREATE TABLE app.lead_custom_filter_terms (
  tenant_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  field_key text COLLATE "C" NOT NULL CHECK (octet_length(field_key) <= 128),
  term bytea NOT NULL CHECK (octet_length(term) = 8),
  PRIMARY KEY (tenant_id, field_key, term, lead_id),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES app.leads(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX lead_custom_filter_lead ON app.lead_custom_filter_terms (tenant_id, lead_id);

CREATE FUNCTION app.lead_custom_term(v jsonb) RETURNS bytea
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT substring(sha256(convert_to(jsonb_typeof(v) || ':' ||
    CASE WHEN jsonb_typeof(v) = 'number' THEN trim_scale((v #>> '{}')::numeric)::text ELSE v::text END, 'UTF8')) FOR 8)
  WHERE jsonb_typeof(v) IN ('number', 'string', 'boolean', 'null')
$$;

CREATE FUNCTION app.lead_custom_terms(p_custom jsonb) RETURNS TABLE (field_key text, v jsonb)
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT key, value FROM jsonb_each(CASE WHEN jsonb_typeof(p_custom) = 'object' THEN p_custom ELSE '{}'::jsonb END)
  WHERE octet_length(key) <= 128 AND jsonb_typeof(value) IN ('number', 'string', 'boolean', 'null')
$$;

REVOKE ALL ON FUNCTION app.lead_custom_term(jsonb), app.lead_custom_terms(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lead_custom_term(jsonb), app.lead_custom_terms(jsonb) TO tradvoy_app;

CREATE FUNCTION app.sync_lead_custom_filter() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  previous jsonb := '{}'::jsonb;
  current_values jsonb := '{}'::jsonb;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL THEN previous := OLD.custom; END IF;
  IF NEW.deleted_at IS NULL THEN current_values := NEW.custom; END IF;
  IF previous = current_values THEN RETURN NULL; END IF;

  DELETE FROM app.lead_custom_filter_terms AS t
  WHERE t.tenant_id = NEW.tenant_id AND t.lead_id = NEW.id
    AND (previous -> t.field_key) IS DISTINCT FROM (current_values -> t.field_key);

  INSERT INTO app.lead_custom_filter_terms (tenant_id, lead_id, field_key, term)
  SELECT NEW.tenant_id, NEW.id, e.field_key, app.lead_custom_term(e.v)
  FROM app.lead_custom_terms(current_values) AS e
  WHERE (previous -> e.field_key) IS DISTINCT FROM e.v;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_lead_custom_filter() FROM PUBLIC;

CREATE TRIGGER sync_lead_custom_filter AFTER INSERT OR UPDATE OF custom, deleted_at ON app.leads
  FOR EACH ROW EXECUTE FUNCTION app.sync_lead_custom_filter();

ALTER TABLE app.lead_custom_filter_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.lead_custom_filter_terms FORCE ROW LEVEL SECURITY;
CREATE POLICY lead_custom_filter_tenant ON app.lead_custom_filter_terms TO tradvoy_app
  USING (tenant_id = (SELECT app.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.tenant_id()));
GRANT SELECT, INSERT, DELETE ON app.lead_custom_filter_terms TO tradvoy_app;

RESET ROLE;
INSERT INTO app.lead_custom_filter_terms (tenant_id, lead_id, field_key, term)
SELECT l.tenant_id, l.id, e.field_key, app.lead_custom_term(e.v)
FROM app.leads AS l CROSS JOIN LATERAL app.lead_custom_terms(l.custom) AS e
WHERE l.deleted_at IS NULL;
