-- 从现有商机回填，锁住并发写直到触发器和回填一同生效；不修改原表权限。
LOCK TABLE app.opportunities IN SHARE ROW EXCLUSIVE MODE;
SET ROLE tradvoy_owner;
CREATE TABLE app.opportunity_stage_totals (
  tenant_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  currency text NOT NULL,
  record_count bigint NOT NULL,
  amount_count bigint NOT NULL,
  amount_total numeric NOT NULL,
  PRIMARY KEY (tenant_id, stage_id, currency),
  FOREIGN KEY (tenant_id, stage_id) REFERENCES app.options (tenant_id, id) ON DELETE CASCADE
);

RESET ROLE;
INSERT INTO app.opportunity_stage_totals
SELECT tenant_id, stage_id, currency, count(*), count(amount), coalesce(sum(amount), 0)
FROM app.opportunities WHERE deleted_at IS NULL
GROUP BY tenant_id, stage_id, currency;

ALTER TABLE app.opportunity_stage_totals ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.opportunity_stage_totals FORCE ROW LEVEL SECURITY;
CREATE POLICY opportunity_stage_totals_read ON app.opportunity_stage_totals
  FOR SELECT TO tradvoy_app USING (tenant_id = app.tenant_id());
GRANT SELECT ON app.opportunity_stage_totals TO tradvoy_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.opportunity_stage_totals TO tradvoy_auth;

-- 仅源表触发器可调用；租户、阶段与币种严格来自本次实际变化的行。
-- 先按桶合并再统一排序取锁，批量更新不会逐条锁桶；元数据修改净增量为零。
CREATE FUNCTION app.apply_opportunity_stage_totals() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE source_rows text;
DECLARE delta record;
DECLARE remaining bigint;
DECLARE priced bigint;
BEGIN
  CASE TG_OP
    WHEN 'INSERT' THEN source_rows :=
      'SELECT tenant_id, stage_id, currency, amount, 1 AS sign FROM new_opportunities WHERE deleted_at IS NULL';
    WHEN 'DELETE' THEN source_rows :=
      'SELECT tenant_id, stage_id, currency, amount, -1 AS sign FROM old_opportunities WHERE deleted_at IS NULL';
    WHEN 'UPDATE' THEN source_rows :=
      'SELECT tenant_id, stage_id, currency, amount, -1 AS sign FROM old_opportunities WHERE deleted_at IS NULL
       UNION ALL
       SELECT tenant_id, stage_id, currency, amount, 1 AS sign FROM new_opportunities WHERE deleted_at IS NULL';
  END CASE;
  FOR delta IN EXECUTE
    'SELECT tenant_id, stage_id, currency, sum(sign) AS records,
            coalesce(sum(sign) FILTER (WHERE amount IS NOT NULL), 0) AS priced,
            coalesce(sum(sign * amount), 0) AS total
       FROM (' || source_rows || ') AS changes
       GROUP BY tenant_id, stage_id, currency
       HAVING sum(sign) <> 0 OR sum(sign) FILTER (WHERE amount IS NOT NULL) <> 0 OR sum(sign * amount) <> 0
       ORDER BY tenant_id, stage_id, currency COLLATE "C"'
  LOOP
    INSERT INTO app.opportunity_stage_totals AS s (tenant_id, stage_id, currency, record_count, amount_count, amount_total)
    VALUES (delta.tenant_id, delta.stage_id, delta.currency, delta.records, delta.priced, delta.total)
    ON CONFLICT (tenant_id, stage_id, currency) DO UPDATE
      SET record_count = s.record_count + excluded.record_count,
          amount_count = s.amount_count + excluded.amount_count,
          amount_total = s.amount_total + excluded.amount_total
    RETURNING record_count, amount_count INTO remaining, priced;
    IF remaining < 0 OR priced < 0 OR priced > remaining THEN
      RAISE check_violation USING MESSAGE = '商机阶段合计不一致';
    END IF;
    IF remaining = 0 THEN
      DELETE FROM app.opportunity_stage_totals
      WHERE tenant_id = delta.tenant_id AND stage_id = delta.stage_id AND currency = delta.currency;
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
ALTER FUNCTION app.apply_opportunity_stage_totals() OWNER TO tradvoy_auth;
REVOKE ALL ON FUNCTION app.apply_opportunity_stage_totals() FROM PUBLIC;

CREATE TRIGGER opportunity_stage_totals_insert AFTER INSERT ON app.opportunities
REFERENCING NEW TABLE AS new_opportunities FOR EACH STATEMENT EXECUTE FUNCTION app.apply_opportunity_stage_totals();
CREATE TRIGGER opportunity_stage_totals_update AFTER UPDATE ON app.opportunities
REFERENCING OLD TABLE AS old_opportunities NEW TABLE AS new_opportunities
FOR EACH STATEMENT EXECUTE FUNCTION app.apply_opportunity_stage_totals();
CREATE TRIGGER opportunity_stage_totals_delete AFTER DELETE ON app.opportunities
REFERENCING OLD TABLE AS old_opportunities FOR EACH STATEMENT EXECUTE FUNCTION app.apply_opportunity_stage_totals();
