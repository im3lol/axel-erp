-- Finance transactions are read incrementally (only lines changed since the last read), so every data refresh no
-- longer scans the whole table with its payloads.
CREATE INDEX IF NOT EXISTS amazon_finance_transactions_updated ON amazon_finance_transactions(updated_at);
-- Free replacement orders, for the replacement notifications, without scanning every order.
CREATE INDEX IF NOT EXISTS rows_order_replacements ON rows ((data->>'replacement-of')) WHERE kind='orders' AND coalesce(data->>'replacement-of','')<>'';
ANALYZE amazon_finance_transactions;
ANALYZE rows;
