-- One-time Finances API backfill, walking backwards in 30-day windows to a fixed target (180 days).
-- Separate from the incremental checkpoint so the live sync never waits for history.
ALTER TABLE amazon_finance_sync
 ADD COLUMN history_target timestamptz,
 ADD COLUMN history_until timestamptz,
 ADD COLUMN history_window_start timestamptz,
 ADD COLUMN history_window_end timestamptz,
 ADD COLUMN history_token text,
 ADD COLUMN history_seen jsonb NOT NULL DEFAULT '[]',
 ADD COLUMN history_next_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN history_status text NOT NULL DEFAULT 'pending',
 ADD COLUMN history_error text,
 ADD COLUMN history_stats jsonb NOT NULL DEFAULT '{}';
