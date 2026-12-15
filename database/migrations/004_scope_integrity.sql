ALTER TABLE amazon_accounts ADD CONSTRAINT amazon_accounts_workspace_identity UNIQUE(workspace_id,id);
ALTER TABLE rows ADD CONSTRAINT rows_account_workspace FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id);
ALTER TABLE uploads ADD CONSTRAINT uploads_account_workspace FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id);
ALTER TABLE notifications ADD CONSTRAINT notifications_account_workspace FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id);
ALTER TABLE jobs ADD CONSTRAINT jobs_account_workspace FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id);
CREATE INDEX rows_workspace_kind ON rows(workspace_id,kind,id);
CREATE INDEX jobs_status_created ON jobs(status,created_at);
