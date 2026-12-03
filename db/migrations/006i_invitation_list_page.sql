-- 只调整待处理邀请的读取索引；同一创建时间也有确定顺序，过期邀请仍可重发。
SET ROLE tradvoy_owner;
CREATE INDEX invitations_pending_page ON app.invitations (tenant_id, created_at DESC, id DESC)
  WHERE accepted_at IS NULL AND revoked_at IS NULL;
DROP INDEX app.invitations_pending;
