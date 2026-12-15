-- Every tracked change to an order line (status, quantities, amounts), kept forever.
-- rows.data holds only the latest state; this table is the timeline.
CREATE TABLE order_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 account_id uuid NOT NULL,
 order_id text NOT NULL,
 line_key text NOT NULL,
 sku text,
 source text NOT NULL,
 change_type text NOT NULL CHECK (change_type IN ('created','updated')),
 amazon_time timestamptz,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 changes jsonb NOT NULL DEFAULT '[]',
 FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id)
);
CREATE INDEX order_events_lookup ON order_events(account_id,order_id,id);
