-- L-13：派生匹配键只用于候选；在现有 RLS 内查询，不引入另一个可读取的业务表。
SET ROLE tradvoy_owner;
CREATE FUNCTION app.lead_duplicate_email(v text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT nullif(lower(regexp_replace(v, '^[[:space:]]+|[[:space:]]+$', '', 'g') COLLATE "default"), '')
$$;
CREATE FUNCTION app.lead_duplicate_phone(v text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT CASE WHEN length(digits) >= 7 THEN reverse(digits) END
  FROM (SELECT regexp_replace(v, '[^0-9]', '', 'g') AS digits) AS input
$$;
CREATE FUNCTION app.lead_duplicate_person(v text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT nullif(regexp_replace(lower(v COLLATE "default"), '[[:space:][:punct:]]+', '', 'g'), '')
$$;
CREATE FUNCTION app.lead_duplicate_company(v text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT nullif(regexp_replace(app.lead_duplicate_person(v),
    '(股份有限公司|有限责任公司|有限公司|集团|公司|incorporated|corporation|company|limited|gmbh|corp|inc|llc|ltd|co)+$', ''), '')
$$;
CREATE FUNCTION app.lead_duplicate_linkedin(v text) RETURNS text
  LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
DECLARE
  parts text[];
  slug text;
  decoded bytea;
BEGIN
  parts := regexp_match(regexp_replace(v, '^[[:space:]]+|[[:space:]]+$', '', 'g'),
    '^(?:https?://)?(?:[^/?#[:space:]]+@)?(?:[^./:@?#[:space:]]+\.)*linkedin\.com(?::[0-9]{1,5})?/+(in|pub|company|school|showcase)/+([^/?#[:space:]]+)(?:[/#?]|$)', 'i');
  IF parts IS NULL THEN RETURN NULL; END IF;
  slug := parts[2];
  IF position('%' IN slug) > 0 AND slug !~ '%(?![0-9A-Fa-f]{2})' THEN
    SELECT string_agg(
      CASE WHEN left(segment[1], 1) = '%' THEN decode(substr(segment[1], 2), 'hex')
      ELSE convert_to(segment[1], 'UTF8') END, ''::bytea ORDER BY ord)
      INTO decoded FROM regexp_matches(slug, '%[0-9A-Fa-f]{2}|[^%]+', 'g') WITH ORDINALITY AS m(segment, ord);
    BEGIN
      slug := convert_from(decoded, 'UTF8');
    EXCEPTION WHEN character_not_in_repertoire OR untranslatable_character THEN
      slug := parts[2];
    END;
  END IF;
  RETURN CASE WHEN lower(parts[1]) IN ('in','pub') THEN 'in/' ELSE 'company/' END || lower(slug COLLATE "default");
END $$;
-- 用定长键，任意合法的 Unicode 人名和公司组合也不会超过 B-tree 单条索引限制。
CREATE FUNCTION app.lead_duplicate_hash(v text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT encode(sha256(convert_to(v, 'UTF8')), 'hex')
$$;
REVOKE ALL ON FUNCTION app.lead_duplicate_email(text), app.lead_duplicate_phone(text),
  app.lead_duplicate_person(text), app.lead_duplicate_company(text), app.lead_duplicate_linkedin(text), app.lead_duplicate_hash(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lead_duplicate_email(text), app.lead_duplicate_phone(text),
  app.lead_duplicate_person(text), app.lead_duplicate_company(text), app.lead_duplicate_linkedin(text), app.lead_duplicate_hash(text) TO tradvoy_app;
-- RLS 可能阻止表达式下推。写入时生成键，读路径用普通列上的可下推比较。
ALTER TABLE app.leads
  ADD COLUMN duplicate_email_key text GENERATED ALWAYS AS (app.lead_duplicate_hash(app.lead_duplicate_email(email::text))) STORED,
  ADD COLUMN duplicate_phone_key text COLLATE "C" GENERATED ALWAYS AS (app.lead_duplicate_phone(phone)) STORED,
  ADD COLUMN duplicate_linkedin_key text GENERATED ALWAYS AS (app.lead_duplicate_hash(app.lead_duplicate_linkedin(linkedin))) STORED,
  ADD COLUMN duplicate_person_key text GENERATED ALWAYS AS (app.lead_duplicate_hash(app.lead_duplicate_person(name))) STORED,
  ADD COLUMN duplicate_company_key text GENERATED ALWAYS AS (app.lead_duplicate_hash(app.lead_duplicate_company(company))) STORED;
CREATE INDEX leads_duplicate_email ON app.leads (tenant_id, duplicate_email_key)
  WHERE deleted_at IS NULL AND duplicate_email_key IS NOT NULL;
CREATE INDEX leads_duplicate_phone ON app.leads (tenant_id, duplicate_phone_key)
  WHERE deleted_at IS NULL AND duplicate_phone_key IS NOT NULL;
CREATE INDEX leads_duplicate_linkedin ON app.leads (tenant_id, duplicate_linkedin_key)
  WHERE deleted_at IS NULL AND duplicate_linkedin_key IS NOT NULL;
CREATE INDEX leads_duplicate_person ON app.leads (tenant_id, duplicate_person_key, duplicate_company_key)
  WHERE deleted_at IS NULL AND duplicate_company_key IS NOT NULL;
