-- 补联系人 LinkedIn 和原号码文本的派生键，不复制公司的名称，不改存量联系人资料。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.contact_word_grams(p_name text,p_email text,p_phone text,p_linkedin text)
RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT g.gram FROM app.contact_lookup_grams(p_name,p_email,p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_linkedin) g
$$;
REVOKE ALL ON FUNCTION app.contact_word_grams(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.contact_word_grams(text,text,text,text) TO tradvoy_app;

CREATE FUNCTION app.sync_contact_words() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND NEW.email::text IS NOT DISTINCT FROM OLD.email::text
       AND NEW.phone IS NOT DISTINCT FROM OLD.phone AND NEW.linkedin IS NOT DISTINCT FROM OLD.linkedin
       AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN RETURN NULL; END IF;
    DELETE FROM app.contacts_lookup_grams WHERE tenant_id = OLD.tenant_id AND record_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.contacts_lookup_grams(tenant_id, record_id, gram)
    SELECT NEW.tenant_id,NEW.id,g.gram FROM app.contact_word_grams(NEW.name,NEW.email::text,NEW.phone,NEW.linkedin) g;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_contact_words() FROM PUBLIC;
DROP TRIGGER sync_lookup ON app.contacts;
CREATE TRIGGER sync_lookup AFTER INSERT OR UPDATE OF name,email,phone,linkedin,deleted_at ON app.contacts
  FOR EACH ROW EXECUTE FUNCTION app.sync_contact_words();
RESET ROLE;
INSERT INTO app.contacts_lookup_grams(tenant_id, record_id, gram)
SELECT r.tenant_id,r.id,g.gram FROM app.contacts r
CROSS JOIN LATERAL app.contact_word_grams(r.name,r.email::text,r.phone,r.linkedin) g
WHERE r.deleted_at IS NULL
ON CONFLICT DO NOTHING;
