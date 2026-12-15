CREATE INDEX rows_order_lookup ON rows(workspace_id,(data->>'amazon-order-id'),account_id) WHERE kind='orders';
CREATE INDEX rows_return_order_lookup ON rows(workspace_id,account_id,(data->>'order-id')) WHERE kind='returns';
CREATE INDEX rows_reimbursement_order_lookup ON rows(workspace_id,account_id,(data->>'amazon-order-id')) WHERE kind='reimbursements';
CREATE INDEX rows_transaction_order_lookup ON rows(workspace_id,account_id,(COALESCE(NULLIF(data->>'order id',''),NULLIF(data->>'order-id',''),data->>'amazon-order-id'))) WHERE kind='transactions';
CREATE INDEX rows_ledger_reference_lookup ON rows(workspace_id,account_id,(data->>'reference id')) WHERE kind='ledger';
