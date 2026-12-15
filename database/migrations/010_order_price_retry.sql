ALTER TABLE amazon_order_snapshots ADD COLUMN detail_after timestamptz;
CREATE INDEX amazon_order_price_retry ON amazon_order_snapshots(account_id,detail_after) WHERE detail_after IS NOT NULL;
UPDATE amazon_order_snapshots SET detail_after=now()+interval '15 minutes'
WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(payload) p WHERE p->>'item-status'='Shipped' AND (p->>'item-price') IS NULL);
