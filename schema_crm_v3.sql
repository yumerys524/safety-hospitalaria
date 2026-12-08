-- CRM v3: soft-delete leads so removing test/duplicate data keeps an audit
-- trail (who removed it and when) instead of destroying rows outright --
-- Yumerys and Israel both have admin access and need to avoid "where did
-- this lead go" confusion.

ALTER TABLE leads ADD COLUMN deleted_at TEXT;
ALTER TABLE leads ADD COLUMN deleted_by_user_id INTEGER;

CREATE INDEX IF NOT EXISTS idx_leads_deleted_at ON leads(deleted_at);
