-- 商机名称候选、来源索引和分来源汇总一次性回填；保留 008 的隔离策略和授权。
LOCK TABLE app.opportunities IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE app.opportunity_stage_totals DROP CONSTRAINT opportunity_stage_totals_pkey;
DELETE FROM app.opportunity_stage_totals;
ALTER TABLE app.opportunity_stage_totals ADD COLUMN source text NOT NULL;
ALTER TABLE app.opportunity_stage_totals ADD PRIMARY KEY (tenant_id, stage_id, currency, source);
INSERT INTO app.opportunity_stage_totals (tenant_id, stage_id, currency, source, record_count, amount_count, amount_total)
SELECT tenant_id, stage_id, currency, source, count(*), count(amount), coalesce(sum(amount), 0)
FROM app.opportunities WHERE deleted_at IS NULL
GROUP BY tenant_id, stage_id, currency, source;

CREATE OR REPLACE FUNCTION app.apply_opportunity_stage_totals() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE source_rows text;
DECLARE delta record;
DECLARE remaining bigint;
DECLARE priced bigint;
BEGIN
  CASE TG_OP
    WHEN 'INSERT' THEN source_rows :=
      'SELECT tenant_id, stage_id, currency, source, amount, 1 AS sign FROM new_opportunities WHERE deleted_at IS NULL';
    WHEN 'DELETE' THEN source_rows :=
      'SELECT tenant_id, stage_id, currency, source, amount, -1 AS sign FROM old_opportunities WHERE deleted_at IS NULL';
    WHEN 'UPDATE' THEN source_rows :=
      'SELECT tenant_id, stage_id, currency, source, amount, -1 AS sign FROM old_opportunities WHERE deleted_at IS NULL
       UNION ALL
       SELECT tenant_id, stage_id, currency, source, amount, 1 AS sign FROM new_opportunities WHERE deleted_at IS NULL';
  END CASE;
  FOR delta IN EXECUTE
    'SELECT tenant_id, stage_id, currency, source, sum(sign) AS records,
            coalesce(sum(sign) FILTER (WHERE amount IS NOT NULL), 0) AS priced,
            coalesce(sum(sign * amount), 0) AS total
       FROM (' || source_rows || ') AS changes
       GROUP BY tenant_id, stage_id, currency, source
       HAVING sum(sign) <> 0 OR sum(sign) FILTER (WHERE amount IS NOT NULL) <> 0 OR sum(sign * amount) <> 0
       ORDER BY tenant_id, stage_id, currency COLLATE "C", source COLLATE "C"'
  LOOP
    INSERT INTO app.opportunity_stage_totals AS s (tenant_id, stage_id, currency, source, record_count, amount_count, amount_total)
    VALUES (delta.tenant_id, delta.stage_id, delta.currency, delta.source, delta.records, delta.priced, delta.total)
    ON CONFLICT (tenant_id, stage_id, currency, source) DO UPDATE
      SET record_count = s.record_count + excluded.record_count,
          amount_count = s.amount_count + excluded.amount_count,
          amount_total = s.amount_total + excluded.amount_total
    RETURNING record_count, amount_count INTO remaining, priced;
    IF remaining < 0 OR priced < 0 OR priced > remaining THEN
      RAISE check_violation USING MESSAGE = '商机阶段合计不一致';
    END IF;
    IF remaining = 0 THEN
      DELETE FROM app.opportunity_stage_totals
      WHERE tenant_id = delta.tenant_id AND stage_id = delta.stage_id AND currency = delta.currency AND source = delta.source;
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;

SET ROLE tradvoy_owner;
CREATE INDEX opportunities_source_recent ON app.opportunities (tenant_id, source, updated_at DESC, id DESC) WHERE deleted_at IS NULL;

CREATE TABLE app.opportunity_name_grams (
  tenant_id uuid NOT NULL,
  opportunity_id uuid NOT NULL,
  gram text COLLATE "C" NOT NULL CHECK (char_length(gram) = 3),
  PRIMARY KEY (tenant_id, gram, opportunity_id),
  FOREIGN KEY (tenant_id, opportunity_id) REFERENCES app.opportunities (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX opportunity_name_grams_opportunity ON app.opportunity_name_grams (tenant_id, opportunity_id);
ALTER TABLE app.opportunity_name_grams ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.opportunity_name_grams FORCE ROW LEVEL SECURITY;
CREATE POLICY opportunity_name_grams_read ON app.opportunity_name_grams
  FOR SELECT TO tradvoy_app USING (tenant_id = (SELECT app.tenant_id()));
GRANT SELECT ON app.opportunity_name_grams TO tradvoy_app;
GRANT SELECT, INSERT, DELETE ON app.opportunity_name_grams TO tradvoy_auth;

-- 同源记录事务，只在名称或软删除状态变化时维护；不向调用方暴露维护函数。
RESET ROLE;
CREATE FUNCTION app.sync_opportunity_name_grams() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.name = OLD.name AND (NEW.deleted_at IS NULL) = (OLD.deleted_at IS NULL) THEN RETURN NULL; END IF;
    DELETE FROM app.opportunity_name_grams WHERE tenant_id = OLD.tenant_id AND opportunity_id = OLD.id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    INSERT INTO app.opportunity_name_grams (tenant_id, opportunity_id, gram)
    SELECT NEW.tenant_id, NEW.id, g.gram FROM app.name_grams(NEW.name) AS g;
  END IF;
  RETURN NULL;
END $$;
ALTER FUNCTION app.sync_opportunity_name_grams() OWNER TO tradvoy_auth;
GRANT EXECUTE ON FUNCTION app.name_grams(text) TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.sync_opportunity_name_grams() FROM PUBLIC;

CREATE TRIGGER sync_opportunity_name_grams AFTER INSERT OR UPDATE OF name, deleted_at ON app.opportunities
  FOR EACH ROW EXECUTE FUNCTION app.sync_opportunity_name_grams();

INSERT INTO app.opportunity_name_grams (tenant_id, opportunity_id, gram)
SELECT o.tenant_id, o.id, g.gram
FROM app.opportunities AS o CROSS JOIN LATERAL app.name_grams(o.name) AS g
WHERE o.deleted_at IS NULL;

-- 列表只取本页涉及的用户。保留原可见条件，阻止优化器为这几个 ID 先读取全公司的成员。
ALTER POLICY users_read ON app.users USING (
  id = (SELECT app.user_id()) OR EXISTS (
    SELECT 1 FROM app.memberships m
    WHERE m.user_id = users.id AND m.tenant_id = (SELECT app.tenant_id())
    OFFSET 0
  )
);
