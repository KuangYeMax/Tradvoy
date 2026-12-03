-- 扩充线索的派生关键词索引，不修改业务数据。联系人原同步触发器不变。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.lead_lookup_grams(p_name text,p_email text,p_phone text,p_company text,p_website text,p_linkedin text)
RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT g.gram FROM app.contact_lookup_grams(p_name,p_email,p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_company) g
  UNION SELECT g.gram FROM app.name_grams(p_website) g
  UNION SELECT g.gram FROM app.name_grams(p_linkedin) g
$$;
REVOKE ALL ON FUNCTION app.lead_lookup_grams(text,text,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lead_lookup_grams(text,text,text,text,text,text) TO tradvoy_app;

CREATE FUNCTION app.sync_lead_lookup() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND NEW.email::text IS NOT DISTINCT FROM OLD.email::text
       AND NEW.phone IS NOT DISTINCT FROM OLD.phone AND NEW.company IS NOT DISTINCT FROM OLD.company
       AND NEW.website IS NOT DISTINCT FROM OLD.website AND NEW.linkedin IS NOT DISTINCT FROM OLD.linkedin
       AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN RETURN NULL; END IF;
    DELETE FROM app.leads_lookup_grams WHERE tenant_id = OLD.tenant_id AND record_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.leads_lookup_grams (tenant_id, record_id, gram)
    SELECT NEW.tenant_id, NEW.id, g.gram
    FROM app.lead_lookup_grams(NEW.name,NEW.email::text,NEW.phone,NEW.company,NEW.website,NEW.linkedin) g;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_lead_lookup() FROM PUBLIC;
DROP TRIGGER sync_lookup ON app.leads;
CREATE TRIGGER sync_lookup AFTER INSERT OR UPDATE OF name,email,phone,company,website,linkedin,deleted_at ON app.leads
  FOR EACH ROW EXECUTE FUNCTION app.sync_lead_lookup();
RESET ROLE;
INSERT INTO app.leads_lookup_grams(tenant_id, record_id, gram)
SELECT r.tenant_id,r.id,g.gram FROM app.leads r
CROSS JOIN LATERAL app.lead_lookup_grams(r.name,r.email::text,r.phone,r.company,r.website,r.linkedin) g
WHERE r.deleted_at IS NULL
ON CONFLICT DO NOTHING;
