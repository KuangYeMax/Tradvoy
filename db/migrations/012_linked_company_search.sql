-- 名称匹配先取当前租户候选，再按真实主键、名称和查看规则回表。不会把公司名复制到联系人或商机。
SET ROLE tradvoy_owner;
CREATE TABLE app.company_name_grams (
  tenant_id uuid NOT NULL,
  company_id uuid NOT NULL,
  gram text COLLATE "C" NOT NULL CHECK (char_length(gram) = 3),
  PRIMARY KEY (tenant_id, gram, company_id),
  FOREIGN KEY (tenant_id, company_id) REFERENCES app.companies(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX company_name_grams_company ON app.company_name_grams (tenant_id, company_id);
ALTER TABLE app.company_name_grams ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.company_name_grams FORCE ROW LEVEL SECURITY;
CREATE POLICY company_name_grams_tenant ON app.company_name_grams TO tradvoy_app
  USING (tenant_id = (SELECT app.tenant_id())) WITH CHECK (tenant_id = (SELECT app.tenant_id()));
GRANT SELECT, INSERT, DELETE ON app.company_name_grams TO tradvoy_app;

CREATE FUNCTION app.sync_company_name_grams() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN RETURN NULL; END IF;
    DELETE FROM app.company_name_grams WHERE tenant_id = OLD.tenant_id AND company_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.company_name_grams (tenant_id, company_id, gram)
    SELECT NEW.tenant_id, NEW.id, g.gram FROM app.name_grams(NEW.name) AS g;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_company_name_grams() FROM PUBLIC;
CREATE TRIGGER sync_company_name_grams AFTER INSERT OR UPDATE OF name, deleted_at ON app.companies
  FOR EACH ROW EXECUTE FUNCTION app.sync_company_name_grams();
RESET ROLE;
INSERT INTO app.company_name_grams(tenant_id, company_id, gram)
SELECT r.tenant_id, r.id, g.gram FROM app.companies r
CROSS JOIN LATERAL app.name_grams(r.name) g WHERE r.deleted_at IS NULL;
