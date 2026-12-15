-- Which rows changed, so each process reloads only those instead of the whole table after every sync.
-- Readers re-read a time window with overlap, so a slow-committing transaction is never missed.
CREATE TABLE rows_changes (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 row_id bigint NOT NULL,
 op char(1) NOT NULL CHECK (op IN ('U','D')),
 changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX rows_changes_at ON rows_changes(changed_at);
CREATE OR REPLACE FUNCTION log_rows_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN INSERT INTO rows_changes(row_id,op) SELECT id,'D' FROM old_rows;
 ELSE INSERT INTO rows_changes(row_id,op) SELECT id,'U' FROM new_rows;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER rows_insert_log AFTER INSERT ON rows REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION log_rows_changes();
CREATE TRIGGER rows_update_log AFTER UPDATE ON rows REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION log_rows_changes();
CREATE TRIGGER rows_delete_log AFTER DELETE ON rows REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION log_rows_changes();
