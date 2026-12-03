-- 003 索引、行级安全和授权。
SET ROLE tradvoy_owner;

-- 列表默认按更新时间倒序翻页；筛选常用列（负责人、状态 / 阶段、外键）都有索引；名称模糊搜用 trigram；自定义字段用 GIN。
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads', 'companies', 'contacts', 'opportunities', 'tasks', 'approvals'] LOOP
    EXECUTE format('CREATE TRIGGER touch BEFORE UPDATE ON app.%I FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at()', t);
    EXECUTE format('CREATE INDEX %I ON app.%I (tenant_id, updated_at DESC, id DESC) WHERE deleted_at IS NULL', t || '_recent', t);
    EXECUTE format('CREATE INDEX %I ON app.%I (tenant_id, owner_id, updated_at DESC) WHERE deleted_at IS NULL', t || '_owner', t);
    EXECUTE format('CREATE INDEX %I ON app.%I (tenant_id, name, id) WHERE deleted_at IS NULL', t || '_by_name', t);
    EXECUTE format('CREATE INDEX %I ON app.%I (tenant_id, created_by)', t || '_creator', t);
    EXECUTE format('CREATE INDEX %I ON app.%I (tenant_id, deleted_at DESC) WHERE deleted_at IS NOT NULL', t || '_trash', t);
    EXECUTE format('CREATE INDEX %I ON app.%I USING gin (name gin_trgm_ops)', t || '_name_trgm', t);
    EXECUTE format('CREATE INDEX %I ON app.%I USING gin (custom jsonb_path_ops)', t || '_custom', t);
  END LOOP;
END $$;
CREATE INDEX leads_status ON app.leads (tenant_id, status_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX leads_email ON app.leads (tenant_id, email) WHERE deleted_at IS NULL AND email IS NOT NULL;
CREATE INDEX leads_invalid_reason ON app.leads (tenant_id, invalid_reason_id) WHERE invalid_reason_id IS NOT NULL;
CREATE INDEX leads_converted_company ON app.leads (tenant_id, converted_company_id) WHERE converted_company_id IS NOT NULL;
CREATE INDEX leads_converted_contact ON app.leads (tenant_id, converted_contact_id) WHERE converted_contact_id IS NOT NULL;
CREATE INDEX leads_converted_opportunity ON app.leads (tenant_id, converted_opportunity_id) WHERE converted_opportunity_id IS NOT NULL;
CREATE INDEX companies_status ON app.companies (tenant_id, status_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX companies_churn_reason ON app.companies (tenant_id, churn_reason_id) WHERE churn_reason_id IS NOT NULL;
CREATE INDEX contacts_company ON app.contacts (tenant_id, company_id) WHERE deleted_at IS NULL;
CREATE INDEX contacts_email ON app.contacts (tenant_id, email) WHERE deleted_at IS NULL AND email IS NOT NULL;
CREATE INDEX opportunities_company ON app.opportunities (tenant_id, company_id) WHERE deleted_at IS NULL;
CREATE INDEX opportunities_stage ON app.opportunities (tenant_id, stage_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX opportunities_lost_reason ON app.opportunities (tenant_id, lost_reason_id) WHERE lost_reason_id IS NOT NULL;
CREATE INDEX opportunities_pause_reason ON app.opportunities (tenant_id, pause_reason_id) WHERE pause_reason_id IS NOT NULL;
CREATE INDEX opportunity_contacts_role ON app.opportunity_contacts (tenant_id, role_id) WHERE role_id IS NOT NULL;
CREATE INDEX tasks_due ON app.tasks (tenant_id, status, due_at) WHERE deleted_at IS NULL;
CREATE INDEX tasks_lead ON app.tasks (tenant_id, lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX tasks_company ON app.tasks (tenant_id, company_id) WHERE company_id IS NOT NULL;
CREATE INDEX tasks_opportunity ON app.tasks (tenant_id, opportunity_id) WHERE opportunity_id IS NOT NULL;
CREATE INDEX approvals_opportunity ON app.approvals (tenant_id, opportunity_id);
CREATE INDEX sessions_tenant ON app.sessions (tenant_id);
CREATE INDEX invitations_invited_by ON app.invitations (invited_by);
CREATE INDEX invitations_role ON app.invitations (tenant_id, role_id);
CREATE INDEX audit_log_actor ON app.audit_log (actor_id);
CREATE INDEX attachments_creator ON app.attachments (created_by);
CREATE INDEX tenants_logo ON app.tenants (id, logo_attachment_id);
CREATE INDEX comments_creator ON app.comments (tenant_id, created_by);
CREATE INDEX custom_field_defs_creator ON app.custom_field_defs (created_by);
CREATE INDEX approvals_approver ON app.approvals (tenant_id, approver_id, status) WHERE approver_id IS NOT NULL;

-- 行级安全：每张表 ENABLE + FORCE；带 tenant_id 的表统一一条策略（USING + WITH CHECK）。
DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'app' AND c.relkind = 'r' LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'app' AND table_name = t AND column_name = 'tenant_id') THEN
      EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.tenant_id()) WITH CHECK (tenant_id = app.tenant_id())', t);
    END IF;
  END LOOP;
END $$;
CREATE POLICY current_tenant ON app.tenants USING (id = app.tenant_id()) WITH CHECK (id = app.tenant_id());
-- 用户：只看得到自己和当前公司的成员；只能改自己。
CREATE POLICY users_read ON app.users FOR SELECT USING (
  id = app.user_id() OR EXISTS (SELECT 1 FROM app.memberships m WHERE m.user_id = users.id AND m.tenant_id = app.tenant_id()));
CREATE POLICY users_update_self ON app.users FOR UPDATE USING (id = app.user_id()) WITH CHECK (id = app.user_id());
-- 会话只经 tradvoy_auth 的函数访问：应用账号没有策略也没有授权。
CREATE POLICY sessions_none ON app.sessions USING (false);

-- 授权：先给全表读写，再按列收回身份 / 归属列；审计只追加；业务表不给 DELETE（软删除），关联表可删。
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA app TO tradvoy_app;
REVOKE ALL ON app.sessions FROM tradvoy_app;
REVOKE INSERT, UPDATE ON app.tenants, app.users FROM tradvoy_app;
REVOKE SELECT ON app.users FROM tradvoy_app;
GRANT SELECT (id, email, username, name, locale, appearance, is_platform_admin, created_at, updated_at) ON app.users TO tradvoy_app;
GRANT UPDATE (name, locale, appearance) ON app.users TO tradvoy_app;
GRANT UPDATE (name, default_locale, time_zone, currency, address, tax_id, logo_attachment_id, approvals_enabled, settings) ON app.tenants TO tradvoy_app;
REVOKE UPDATE ON app.audit_log FROM tradvoy_app;
GRANT DELETE ON app.opportunity_contacts, app.task_participants, app.memberships, app.roles, app.custom_field_defs, app.options TO tradvoy_app;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT DISTINCT table_name FROM information_schema.columns
           WHERE table_schema = 'app' AND column_name IN ('id', 'tenant_id', 'created_at', 'created_by')
             AND table_name NOT IN ('tenants', 'users', 'sessions', 'audit_log') LOOP
    EXECUTE format('REVOKE UPDATE ON app.%I FROM tradvoy_app', r.table_name);
    EXECUTE (SELECT format('GRANT UPDATE (%s) ON app.%I TO tradvoy_app',
             string_agg(quote_ident(column_name), ', '), r.table_name)
             FROM information_schema.columns WHERE table_schema = 'app' AND table_name = r.table_name
               AND column_name NOT IN ('id', 'tenant_id', 'created_at', 'created_by'));
  END LOOP;
END $$;
-- 邀请令牌和 API 密钥摘要发出后不能改。
REVOKE UPDATE (token_hash, email) ON app.invitations FROM tradvoy_app;
REVOKE UPDATE (token_hash, last4, user_id) ON app.api_keys FROM tradvoy_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA app TO tradvoy_app;
GRANT EXECUTE ON FUNCTION app.tenant_id(), app.user_id() TO tradvoy_app, tradvoy_auth;
