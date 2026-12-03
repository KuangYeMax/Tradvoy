-- 内置角色在前，时间相同按 ID 排序，当前公司的角色列表不用全量排序。
SET ROLE tradvoy_owner;
CREATE INDEX roles_tenant_page ON app.roles (tenant_id, builtin DESC, created_at, id);
