-- 规则主体用同公司外键绑定；成员或角色删除后，不残留失效的授权引用。
SET ROLE tradvoy_owner;

CREATE TABLE app.data_rule_members (
  tenant_id uuid NOT NULL,
  rule_id uuid NOT NULL,
  user_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, rule_id, user_id),
  FOREIGN KEY (tenant_id, rule_id) REFERENCES app.data_rules(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app.memberships(tenant_id, user_id) ON DELETE CASCADE
);
CREATE INDEX data_rule_members_user ON app.data_rule_members (tenant_id, user_id, rule_id);

CREATE TABLE app.data_rule_roles (
  tenant_id uuid NOT NULL,
  rule_id uuid NOT NULL,
  role_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, rule_id, role_id),
  FOREIGN KEY (tenant_id, rule_id) REFERENCES app.data_rules(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id) REFERENCES app.roles(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX data_rule_roles_role ON app.data_rule_roles (tenant_id, role_id, rule_id);

ALTER TABLE app.data_rule_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.data_rule_members FORCE ROW LEVEL SECURITY;
ALTER TABLE app.data_rule_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.data_rule_roles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.data_rule_members USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());
CREATE POLICY tenant_isolation ON app.data_rule_roles USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id());

-- 每家公司最多 64 条。空槽可重用，数据库约束兜底并发写入。
ALTER TABLE app.data_rules ADD COLUMN slot integer;
CREATE INDEX data_rules_page ON app.data_rules (tenant_id, kind, created_at, id);

RESET ROLE;
INSERT INTO app.data_rule_members (tenant_id, rule_id, user_id)
SELECT DISTINCT r.tenant_id, r.id, m.user_id
FROM app.data_rules r JOIN app.memberships m ON m.tenant_id = r.tenant_id AND m.user_id = ANY(r.user_ids);
INSERT INTO app.data_rule_roles (tenant_id, rule_id, role_id)
SELECT DISTINCT r.tenant_id, r.id, t.id
FROM app.data_rules r JOIN app.roles t ON t.tenant_id = r.tenant_id AND t.id = ANY(r.role_ids);
WITH slots AS (
  SELECT tenant_id, id, row_number() OVER (PARTITION BY tenant_id ORDER BY created_at, id) AS n FROM app.data_rules
)
UPDATE app.data_rules r SET slot = s.n FROM slots s WHERE r.tenant_id = s.tenant_id AND r.id = s.id;

SET ROLE tradvoy_owner;
ALTER TABLE app.data_rules ALTER COLUMN slot SET NOT NULL, ADD CHECK (slot BETWEEN 1 AND 64), ADD UNIQUE (tenant_id, slot);
ALTER TABLE app.data_rules DROP COLUMN user_ids, DROP COLUMN role_ids;
RESET ROLE;
GRANT SELECT, INSERT, DELETE ON app.data_rule_members, app.data_rule_roles TO tradvoy_app;
