-- 短词只写入派生键。公司仍用自身的索引，绝不把关联公司名复制进联系人。
SET ROLE tradvoy_owner;

CREATE FUNCTION app.contact_short_grams(p_name text,p_email text,p_phone text,p_linkedin text)
RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT DISTINCT g.gram FROM unnest(ARRAY[p_name,p_email,p_phone,p_linkedin]) AS v(value)
  CROSS JOIN LATERAL app.short_search_grams(v.value) g
$$;
REVOKE ALL ON FUNCTION app.contact_short_grams(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.contact_short_grams(text,text,text,text) TO tradvoy_app;

CREATE OR REPLACE FUNCTION app.contact_word_grams(p_name text,p_email text,p_phone text,p_linkedin text)
RETURNS TABLE (gram text)
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT g.gram FROM app.contact_lookup_grams(p_name,p_email,p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_phone) g
  UNION SELECT g.gram FROM app.name_grams(p_linkedin) g
  UNION SELECT g.gram FROM app.contact_short_grams(p_name,p_email,p_phone,p_linkedin) g
$$;

ALTER TABLE app.company_name_grams DROP CONSTRAINT company_name_grams_gram_check;
ALTER TABLE app.company_name_grams ADD CONSTRAINT company_name_grams_gram_check CHECK (char_length(gram) BETWEEN 1 AND 3);
CREATE OR REPLACE FUNCTION app.sync_company_name_grams() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN RETURN NULL; END IF;
    DELETE FROM app.company_name_grams WHERE tenant_id = OLD.tenant_id AND company_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.company_name_grams(tenant_id, company_id, gram)
    SELECT NEW.tenant_id, NEW.id, g.gram FROM (
      SELECT gram FROM app.name_grams(NEW.name)
      UNION SELECT gram FROM app.short_search_grams(NEW.name)
    ) g;
  END IF;
  RETURN NULL;
END $$;

RESET ROLE;
INSERT INTO app.contacts_lookup_grams(tenant_id,record_id,gram)
SELECT r.tenant_id,r.id,g.gram FROM app.contacts r
CROSS JOIN LATERAL app.contact_short_grams(r.name,r.email::text,r.phone,r.linkedin) g
WHERE r.deleted_at IS NULL ON CONFLICT DO NOTHING;

INSERT INTO app.company_name_grams(tenant_id,company_id,gram)
SELECT r.tenant_id,r.id,g.gram FROM app.companies r
CROSS JOIN LATERAL app.short_search_grams(r.name) g
WHERE r.deleted_at IS NULL ON CONFLICT DO NOTHING;
