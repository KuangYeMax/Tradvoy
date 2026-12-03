-- 线索名称候选索引：按公司取三个字组成的候选，再用原 ILIKE 校对。
SET ROLE tradvoy_owner;

CREATE TABLE app.lead_name_grams (
  tenant_id uuid NOT NULL,
  lead_id uuid NOT NULL,
  gram text COLLATE "C" NOT NULL CHECK (char_length(gram) = 3),
  PRIMARY KEY (tenant_id, gram, lead_id),
  FOREIGN KEY (tenant_id, lead_id) REFERENCES app.leads(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX lead_name_grams_lead ON app.lead_name_grams (tenant_id, lead_id);

CREATE FUNCTION app.name_grams(p_name text) RETURNS TABLE (gram text)
  LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT DISTINCT substr(n, pos, 3)
  FROM (SELECT lower(p_name) AS n) s
  CROSS JOIN LATERAL generate_series(1, char_length(n) - 2) AS pos
$$;
REVOKE ALL ON FUNCTION app.name_grams(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.name_grams(text) TO tradvoy_app;

CREATE FUNCTION app.sync_lead_name_grams() RETURNS trigger
  LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN
      RETURN NULL;
    END IF;
    DELETE FROM app.lead_name_grams WHERE tenant_id = OLD.tenant_id AND lead_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.lead_name_grams (tenant_id, lead_id, gram)
    SELECT NEW.tenant_id, NEW.id, g.gram FROM app.name_grams(NEW.name) AS g;
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION app.sync_lead_name_grams() FROM PUBLIC;

CREATE TRIGGER sync_lead_name_grams AFTER INSERT OR UPDATE OF name, deleted_at ON app.leads
  FOR EACH ROW EXECUTE FUNCTION app.sync_lead_name_grams();

ALTER TABLE app.lead_name_grams ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.lead_name_grams FORCE ROW LEVEL SECURITY;
CREATE POLICY lead_name_grams_tenant ON app.lead_name_grams TO tradvoy_app
  USING (tenant_id = (SELECT app.tenant_id()))
  WITH CHECK (tenant_id = (SELECT app.tenant_id()));
-- 触发器沿用调用角色；应用只可在当前公司同步派生索引，不能更新其身份列。
GRANT SELECT, INSERT, DELETE ON app.lead_name_grams TO tradvoy_app;

-- 迁移在管理员事务内一次性补齐旧数据。触发器和此补齐一起提交。
RESET ROLE;
INSERT INTO app.lead_name_grams (tenant_id, lead_id, gram)
SELECT l.tenant_id, l.id, g.gram
FROM app.leads AS l CROSS JOIN LATERAL app.name_grams(l.name) AS g
WHERE l.deleted_at IS NULL;
