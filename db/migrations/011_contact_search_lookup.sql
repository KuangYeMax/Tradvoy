-- RLS 下 ILIKE/LIKE 不保证走表达式 GIN。先用按租户隔离的等值候选索引，回表后校验整词和应用权限。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.contact_search_digits(v text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
  AS $$ SELECT regexp_replace(v, '[^0-9]', '', 'g') $$;
REVOKE ALL ON FUNCTION app.contact_search_digits(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.contact_search_digits(text) TO tradvoy_app;

CREATE FUNCTION app.contact_lookup_grams(p_name text, p_email text, p_phone text) RETURNS TABLE (gram text)
  LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT g.gram FROM app.name_grams(p_name) g
  UNION SELECT g.gram FROM app.name_grams(p_email) g
  UNION SELECT g.gram FROM app.name_grams(app.contact_search_digits(p_phone)) g
$$;
REVOKE ALL ON FUNCTION app.contact_lookup_grams(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.contact_lookup_grams(text, text, text) TO tradvoy_app;

CREATE FUNCTION app.sync_contact_lookup() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND NEW.email::text IS NOT DISTINCT FROM OLD.email::text
       AND NEW.phone IS NOT DISTINCT FROM OLD.phone AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN
      RETURN NULL;
    END IF;
    EXECUTE format('DELETE FROM app.%I WHERE tenant_id = $1 AND record_id = $2', TG_TABLE_NAME || '_lookup_grams')
      USING OLD.tenant_id, OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    EXECUTE format('INSERT INTO app.%I (tenant_id, record_id, gram)
      SELECT $1, $2, g.gram FROM app.contact_lookup_grams($3, $4, $5) g', TG_TABLE_NAME || '_lookup_grams')
      USING NEW.tenant_id, NEW.id, NEW.name, NEW.email::text, NEW.phone;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_contact_lookup() FROM PUBLIC;
DO $$
DECLARE tab text; grams text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['leads', 'contacts'] LOOP
    grams := tab || '_lookup_grams';
    EXECUTE format('CREATE TABLE app.%I (
      tenant_id uuid NOT NULL, record_id uuid NOT NULL, gram text COLLATE "C" NOT NULL,
      PRIMARY KEY (tenant_id, gram, record_id),
      FOREIGN KEY (tenant_id, record_id) REFERENCES app.%I(tenant_id, id) ON DELETE CASCADE)', grams, tab);
    EXECUTE format('CREATE INDEX ON app.%I (tenant_id, record_id)', grams);
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', grams);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', grams);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO tradvoy_app USING (tenant_id = (SELECT app.tenant_id())) WITH CHECK (tenant_id = (SELECT app.tenant_id()))', grams);
    EXECUTE format('GRANT SELECT, INSERT, DELETE ON app.%I TO tradvoy_app', grams);
    EXECUTE format('CREATE TRIGGER sync_lookup AFTER INSERT OR UPDATE OF name, email, phone, deleted_at ON app.%I
      FOR EACH ROW EXECUTE FUNCTION app.sync_contact_lookup()', tab);
  END LOOP;
END $$;

RESET ROLE;
INSERT INTO app.leads_lookup_grams(tenant_id, record_id, gram)
SELECT r.tenant_id, r.id, g.gram FROM app.leads r
CROSS JOIN LATERAL app.contact_lookup_grams(r.name, r.email::text, r.phone) g WHERE r.deleted_at IS NULL;
INSERT INTO app.contacts_lookup_grams(tenant_id, record_id, gram)
SELECT r.tenant_id, r.id, g.gram FROM app.contacts r
CROSS JOIN LATERAL app.contact_lookup_grams(r.name, r.email::text, r.phone) g WHERE r.deleted_at IS NULL;
