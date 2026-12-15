ALTER TABLE jobs DROP CONSTRAINT jobs_type_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_type_check CHECK(type IN ('full','recent','backup','event-sync'));
CREATE TABLE amazon_event_connections (
 account_id uuid PRIMARY KEY REFERENCES amazon_accounts(id),
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 enabled boolean NOT NULL DEFAULT false,
 subscriptions jsonb NOT NULL DEFAULT '{}',
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id)
);
CREATE TABLE amazon_event_inbox (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL,
 account_id uuid NOT NULL,
 notification_id text NOT NULL,
 kind text NOT NULL,
 event_at timestamptz NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now(),
 payload jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','processed','failed')),
 attempts integer NOT NULL DEFAULT 0,
 available_at timestamptz NOT NULL DEFAULT now(),
 processed_at timestamptz,
 error text,
 UNIQUE(account_id,notification_id),
 FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id)
);
CREATE INDEX amazon_events_scope ON amazon_event_inbox(workspace_id,account_id,id DESC);
CREATE INDEX amazon_events_pending ON amazon_event_inbox(available_at,account_id) WHERE status='pending';
