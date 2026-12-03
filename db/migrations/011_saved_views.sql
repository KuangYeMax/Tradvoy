-- 保存视图（VW-01、VW-02）：每类记录的列表 / 看板顶部的视图页签。存筛选、排序、列、分组、视图类型（只存字段键和选项编号，不存名字）。
-- 可见范围：公司全员 / 仅自己。只有创建人能改、删；「全部」视图是前端内置的，不进表。
SET ROLE tradvoy_owner;

CREATE TABLE app.saved_views (
  tenant_id uuid NOT NULL REFERENCES app.tenants(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  object text NOT NULL CHECK (object IN ('leads', 'companies', 'contacts', 'opportunities', 'tasks')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  icon text NOT NULL DEFAULT 'bookmark' CHECK (length(icon) <= 40),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'company')),
  state jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(state) = 'object' AND length(state::text) <= 8000),
  sort int NOT NULL DEFAULT 0,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, created_by) REFERENCES app.memberships(tenant_id, user_id) ON DELETE CASCADE
);
CREATE INDEX saved_views_object ON app.saved_views (tenant_id, object, sort, created_at, id);
CREATE INDEX saved_views_creator ON app.saved_views (tenant_id, created_by);

ALTER TABLE app.saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.saved_views FORCE ROW LEVEL SECURITY;
CREATE POLICY saved_views_read ON app.saved_views FOR SELECT
  USING (tenant_id = app.tenant_id() AND (visibility = 'company' OR created_by = app.user_id()));
CREATE POLICY saved_views_insert ON app.saved_views FOR INSERT
  WITH CHECK (tenant_id = app.tenant_id() AND created_by = app.user_id());
CREATE POLICY saved_views_update ON app.saved_views FOR UPDATE
  USING (tenant_id = app.tenant_id() AND created_by = app.user_id())
  WITH CHECK (tenant_id = app.tenant_id() AND created_by = app.user_id());
CREATE POLICY saved_views_delete ON app.saved_views FOR DELETE
  USING (tenant_id = app.tenant_id() AND created_by = app.user_id());

GRANT SELECT, INSERT, DELETE ON app.saved_views TO tradvoy_app;
GRANT UPDATE (name, icon, visibility, state, sort, updated_at) ON app.saved_views TO tradvoy_app;
