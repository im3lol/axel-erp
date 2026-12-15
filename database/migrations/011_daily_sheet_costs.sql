CREATE TABLE sheet_daily_sync (
 workspace_id uuid PRIMARY KEY REFERENCES workspaces(id),
 last_success timestamptz,
 last_attempt timestamptz,
 retry_after timestamptz,
 status text NOT NULL DEFAULT 'pending',
 error text,
 summary jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE cost_refresh_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 account text NOT NULL,
 kind text NOT NULL,
 ukey text NOT NULL,
 asin text NOT NULL,
 before_value text,
 after_value text NOT NULL,
 source jsonb NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cost_refresh_history_scope ON cost_refresh_history(workspace_id,ukey,id DESC);
