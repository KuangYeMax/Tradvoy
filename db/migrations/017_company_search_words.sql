-- 公司列表的多字段索引独立于关联搜索的公司名索引。
SET ROLE tradvoy_owner;
CREATE TABLE app.company_lookup_grams (
  tenant_id uuid NOT NULL,
  record_id uuid NOT NULL,
  gram text COLLATE "C" NOT NULL CHECK (char_length(gram) BETWEEN 1 AND 3),
  PRIMARY KEY (tenant_id, gram, record_id),
  FOREIGN KEY (tenant_id, record_id) REFERENCES app.companies(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX company_lookup_grams_record ON app.company_lookup_grams (tenant_id, record_id);
ALTER TABLE app.company_lookup_grams ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.company_lookup_grams FORCE ROW LEVEL SECURITY;
CREATE POLICY company_lookup_grams_tenant ON app.company_lookup_grams TO tradvoy_app
  USING (tenant_id = (SELECT app.tenant_id())) WITH CHECK (tenant_id = (SELECT app.tenant_id()));
GRANT SELECT, INSERT, DELETE ON app.company_lookup_grams TO tradvoy_app;

CREATE FUNCTION app.company_lookup_terms(p_name text,p_website text,p_linkedin text) RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT g.gram FROM unnest(ARRAY[p_name,p_website,p_linkedin]) v(value)
  CROSS JOIN LATERAL app.name_grams(v.value) g
  UNION
  SELECT g.gram FROM unnest(ARRAY[p_name,p_website,p_linkedin]) v(value)
  CROSS JOIN LATERAL app.short_search_grams(v.value) g
$$;
REVOKE ALL ON FUNCTION app.company_lookup_terms(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.company_lookup_terms(text,text,text) TO tradvoy_app;

CREATE FUNCTION app.sync_company_lookup_grams() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name IS NOT DISTINCT FROM OLD.name AND NEW.website IS NOT DISTINCT FROM OLD.website
       AND NEW.linkedin IS NOT DISTINCT FROM OLD.linkedin
       AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN RETURN NULL; END IF;
    DELETE FROM app.company_lookup_grams WHERE tenant_id = OLD.tenant_id AND record_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.company_lookup_grams(tenant_id, record_id, gram)
    SELECT NEW.tenant_id, NEW.id, g.gram FROM app.company_lookup_terms(NEW.name,NEW.website,NEW.linkedin) g;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_company_lookup_grams() FROM PUBLIC;
CREATE TRIGGER sync_company_lookup_grams AFTER INSERT OR UPDATE OF name, website, linkedin, deleted_at ON app.companies
  FOR EACH ROW EXECUTE FUNCTION app.sync_company_lookup_grams();

RESET ROLE;
INSERT INTO app.company_lookup_grams(tenant_id,record_id,gram)
SELECT r.tenant_id,r.id,g.gram FROM app.companies r
CROSS JOIN LATERAL app.company_lookup_terms(r.name,r.website,r.linkedin) g WHERE r.deleted_at IS NULL;
