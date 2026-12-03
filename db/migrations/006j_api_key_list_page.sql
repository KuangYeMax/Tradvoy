-- 保留外键需要的全量索引，只让未吊销密钥的列表跳过排序。
SET ROLE tradvoy_owner;
CREATE INDEX api_keys_active_page ON app.api_keys (tenant_id, user_id, created_at DESC, id DESC)
  WHERE revoked_at IS NULL;
