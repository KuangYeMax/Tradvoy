-- 004 出厂默认：三个内置角色（照 NocoCRM 默认数据范围）和选项字典（照 NocoCRM schema.ts 原样）。新公司开通时复制一份。
SET ROLE tradvoy_owner;

CREATE FUNCTION app.default_role_permissions(p_key text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_key
    WHEN 'admin' THEN '{"admin": true}'::jsonb
    ELSE jsonb_build_object(
      'pages', '["*"]'::jsonb,
      'objects', (SELECT jsonb_object_agg(o, jsonb_build_object(
          'view', 'all',
          'create', true,
          'edit', CASE WHEN p_key = 'sales-manager' THEN 'all' ELSE 'own' END,
          'delete', CASE WHEN p_key = 'sales-manager' THEN 'created' WHEN o = 'approvals' THEN 'own' ELSE 'none' END))
        FROM unnest(ARRAY['leads', 'companies', 'contacts', 'opportunities', 'tasks', 'approvals']) o),
      'capabilities', CASE WHEN p_key = 'sales-manager' THEN '["assign", "approve", "export", "sendWhatsApp"]'::jsonb ELSE '["sendWhatsApp"]'::jsonb END)
  END
$$;

CREATE FUNCTION app.seed_tenant_defaults(p_tenant uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO app.roles (tenant_id, key, name, builtin, permissions) VALUES
    (p_tenant, 'admin', '', true, app.default_role_permissions('admin')),
    (p_tenant, 'sales-manager', '', true, app.default_role_permissions('sales-manager')),
    (p_tenant, 'sales-representative', '', true, app.default_role_permissions('sales-representative'))
  ON CONFLICT DO NOTHING;
  INSERT INTO app.options (tenant_id, set_key, key, sort, builtin, kind, probability, color)
  SELECT p_tenant, d.set_key, d.key, d.sort, d.builtin, d.kind, d.probability, d.color FROM (VALUES
    ('leadStatus', 'new', 1, true, 'open', NULL::numeric, 'blue'),
    ('leadStatus', 'working', 2, false, 'open', NULL, 'orange'),
    ('leadStatus', 'nurturing', 3, false, 'open', NULL, 'purple'),
    ('leadStatus', 'converted', 4, true, 'converted', NULL, 'green'),
    ('leadStatus', 'invalid', 5, true, 'invalid', NULL, 'default'),
    ('companyStatus', 'prospect', 1, false, 'open', NULL, 'blue'),
    ('companyStatus', 'qualified', 2, false, 'open', NULL, 'orange'),
    ('companyStatus', 'customer', 3, true, 'customer', NULL, 'green'),
    ('companyStatus', 'inactive', 4, false, 'open', NULL, 'default'),
    ('companyStatus', 'churned', 5, true, 'churned', NULL, 'red'),
    ('stage', 'contact', 1, false, 'open', 0.10, 'default'),
    ('stage', 'qualification', 2, false, 'open', 0.25, 'blue'),
    ('stage', 'validation', 3, false, 'open', 0.45, 'cyan'),
    ('stage', 'proposal', 4, false, 'open', 0.60, 'purple'),
    ('stage', 'negotiation', 5, false, 'open', 0.75, 'orange'),
    ('stage', 'contract', 6, false, 'open', 0.90, 'gold'),
    ('stage', 'won', 7, true, 'won', 1, 'green'),
    ('stage', 'lost', 8, true, 'lost', 0, 'red'),
    ('stage', 'paused', 9, true, 'paused', 0, 'default'),
    ('invalidReason', 'notTarget', 1, false, 'open', NULL, 'default'),
    ('invalidReason', 'badContact', 2, false, 'open', NULL, 'default'),
    ('invalidReason', 'duplicate', 3, false, 'open', NULL, 'default'),
    ('invalidReason', 'noNeed', 4, false, 'open', NULL, 'default'),
    ('invalidReason', 'student', 5, false, 'open', NULL, 'default'),
    ('invalidReason', 'competitor', 6, false, 'open', NULL, 'default'),
    ('invalidReason', 'other', 7, false, 'open', NULL, 'default'),
    ('churnReason', 'price', 1, false, 'open', NULL, 'default'),
    ('churnReason', 'toCompetitor', 2, false, 'open', NULL, 'default'),
    ('churnReason', 'businessChange', 3, false, 'open', NULL, 'default'),
    ('churnReason', 'serviceDissatisfied', 4, false, 'open', NULL, 'default'),
    ('churnReason', 'closedOrMerged', 5, false, 'open', NULL, 'default'),
    ('churnReason', 'other', 6, false, 'open', NULL, 'default'),
    ('lostReason', 'price', 1, false, 'open', NULL, 'default'),
    ('lostReason', 'toCompetitor', 2, false, 'open', NULL, 'default'),
    ('lostReason', 'noBudget', 3, false, 'open', NULL, 'default'),
    ('lostReason', 'noDecision', 4, false, 'open', NULL, 'default'),
    ('lostReason', 'requirementMismatch', 5, false, 'open', NULL, 'default'),
    ('lostReason', 'timing', 6, false, 'open', NULL, 'default'),
    ('lostReason', 'other', 7, false, 'open', NULL, 'default'),
    ('pauseReason', 'budgetDeferred', 1, false, 'open', NULL, 'default'),
    ('pauseReason', 'priorityChanged', 2, false, 'open', NULL, 'default'),
    ('pauseReason', 'decisionDelayed', 3, false, 'open', NULL, 'default'),
    ('pauseReason', 'waitingOnCustomer', 4, false, 'open', NULL, 'default'),
    ('pauseReason', 'other', 5, false, 'open', NULL, 'default'),
    ('contactRole', 'decisionMaker', 1, false, 'open', NULL, 'default'),
    ('contactRole', 'champion', 2, false, 'open', NULL, 'default'),
    ('contactRole', 'evaluator', 3, false, 'open', NULL, 'default'),
    ('contactRole', 'influencer', 4, false, 'open', NULL, 'default'),
    ('contactRole', 'user', 5, false, 'open', NULL, 'default'),
    ('contactRole', 'blocker', 6, false, 'open', NULL, 'default'),
    ('contactRole', 'other', 7, false, 'open', NULL, 'default')
  ) AS d(set_key, key, sort, builtin, kind, probability, color)
  ON CONFLICT DO NOTHING;
END $$;
