CREATE TABLE amazon_orders_sync (
 account_id uuid PRIMARY KEY REFERENCES amazon_accounts(id) ON DELETE CASCADE,
 cursor_at timestamptz,
 window_start timestamptz,
 window_end timestamptz,
 next_token text,
 window_started_at timestamptz,
 seen_tokens jsonb NOT NULL DEFAULT '[]',
 next_run_at timestamptz NOT NULL DEFAULT now(),
 last_success timestamptz,
 last_attempt timestamptz,
 error text,
 tokens numeric NOT NULL DEFAULT 10,
 token_at timestamptz NOT NULL DEFAULT now(),
 rate numeric NOT NULL DEFAULT 0.0056,
 status text NOT NULL DEFAULT 'pending',
 stats jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE amazon_order_snapshots (
 account_id uuid NOT NULL REFERENCES amazon_accounts(id) ON DELETE CASCADE,
 order_id text NOT NULL,
 payload jsonb NOT NULL,
 error text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,order_id)
);
CREATE INDEX amazon_order_snapshots_review ON amazon_order_snapshots(account_id) WHERE error IS NOT NULL;
