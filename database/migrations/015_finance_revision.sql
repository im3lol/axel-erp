-- New or changed Finances API transactions change profit figures: refresh the calculated data like rows do.
CREATE TRIGGER amazon_finance_transactions_insert_revision AFTER INSERT ON amazon_finance_transactions REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_changed_rows_revision();
CREATE TRIGGER amazon_finance_transactions_update_revision AFTER UPDATE ON amazon_finance_transactions REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_changed_rows_revision();
CREATE TRIGGER amazon_finance_transactions_delete_revision AFTER DELETE ON amazon_finance_transactions REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_changed_rows_revision();
