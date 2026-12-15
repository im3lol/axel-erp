-- Finances API v2024-06-19 (listTransactions): per-order money before the settlement report arrives.
-- Kept apart from rows so dashboards built on settlements never count the same money twice.
CREATE TABLE amazon_finance_sync (
 account_id uuid PRIMARY KEY REFERENCES amazon_accounts(id) ON DELETE CASCADE,
 cursor_at timestamptz,
 last_full_at timestamptz,
 window_start timestamptz,
 window_end timestamptz,
 window_full boolean NOT NULL DEFAULT false,
 next_token text,
 seen_tokens jsonb NOT NULL DEFAULT '[]',
 next_run_at timestamptz NOT NULL DEFAULT now(),
 last_success timestamptz,
 last_attempt timestamptz,
 status text NOT NULL DEFAULT 'pending',
 error text,
 stats jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE amazon_finance_transactions (
 account_id uuid NOT NULL,
 workspace_id uuid NOT NULL,
 transaction_id text NOT NULL,
 order_id text,
 transaction_type text NOT NULL,
 status text NOT NULL,
 posted_at timestamptz NOT NULL,
 total numeric NOT NULL,
 currency text NOT NULL,
 record jsonb NOT NULL,
 payload jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,transaction_id),
 FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id)
);
CREATE INDEX amazon_finance_transactions_order ON amazon_finance_transactions(account_id,order_id);
