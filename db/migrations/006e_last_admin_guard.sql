-- P-04：同一公司的管理员减少必须串行。保护表不保存成员信息，也不授予应用账号访问权。
SET ROLE tradvoy_owner;
CREATE TABLE app.tenant_admin_guard (
  tenant_id uuid PRIMARY KEY REFERENCES app.tenants(id) ON DELETE CASCADE,
  revision bigint NOT NULL DEFAULT 0
);
ALTER TABLE app.tenant_admin_guard ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.tenant_admin_guard FORCE ROW LEVEL SECURITY;
CREATE POLICY auth_only ON app.tenant_admin_guard USING (false) WITH CHECK (false);
GRANT SELECT, INSERT, UPDATE ON app.tenant_admin_guard TO tradvoy_auth;
RESET ROLE;

CREATE OR REPLACE FUNCTION app.keep_last_admin() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE t uuid := OLD.tenant_id;
BEGIN
  IF OLD.status <> 'active' OR NOT EXISTS (
    SELECT 1 FROM app.roles r WHERE r.tenant_id = t AND r.id = OLD.role_id AND r.key = 'admin'
  ) OR NOT EXISTS (SELECT 1 FROM app.tenants x WHERE x.id = t) THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = 'active' AND NEW.role_id = OLD.role_id THEN RETURN NULL; END IF;
  END IF;

  -- 只让同一公司的减少操作争同一行；写锁持有到提交/回滚。不能用只读计数或只等待锁。
  INSERT INTO app.tenant_admin_guard AS g (tenant_id) VALUES (t)
  ON CONFLICT (tenant_id) DO UPDATE SET revision = g.revision + 1;

  -- 分开两条 SQL：READ COMMITTED 在 VOLATILE 触发器的下一条语句读到先前持锁事务提交后的状态。
  -- 更强隔离级别如果遇到过期快照，对保护行的并发写入会使其中一个事务回滚。
  IF NOT EXISTS (
    SELECT 1 FROM app.memberships m JOIN app.roles r ON r.tenant_id = m.tenant_id AND r.id = m.role_id
    WHERE m.tenant_id = t AND m.status = 'active' AND r.key = 'admin'
  ) THEN
    RAISE EXCEPTION 'LAST_ADMIN' USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
