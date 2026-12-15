-- Sync checkpoints and empty upserts must not evict calculated business data.
DROP TRIGGER IF EXISTS rows_revision ON rows;
DROP TRIGGER IF EXISTS notes_revision ON notes;
CREATE OR REPLACE FUNCTION bump_changed_rows_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changed boolean;
BEGIN
 IF TG_OP='DELETE' THEN SELECT EXISTS(SELECT 1 FROM old_rows) INTO changed;
 ELSE SELECT EXISTS(SELECT 1 FROM new_rows) INTO changed;
 END IF;
 IF changed THEN UPDATE data_revision SET version=version+1 WHERE id=1; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER rows_insert_revision AFTER INSERT ON rows REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_changed_rows_revision();
CREATE TRIGGER rows_update_revision AFTER UPDATE ON rows REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_changed_rows_revision();
CREATE TRIGGER rows_delete_revision AFTER DELETE ON rows REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_changed_rows_revision();
CREATE OR REPLACE FUNCTION bump_business_notes_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changed boolean;
BEGIN
 IF TG_OP='INSERT' THEN SELECT EXISTS(SELECT 1 FROM new_rows WHERE kind IN ('order-cost','claim','reorder','product-source')) INTO changed;
 ELSIF TG_OP='DELETE' THEN SELECT EXISTS(SELECT 1 FROM old_rows WHERE kind IN ('order-cost','claim','reorder','product-source')) INTO changed;
 ELSE SELECT EXISTS(SELECT 1 FROM new_rows n FULL JOIN old_rows o USING(kind,ukey) WHERE (n.kind IN ('order-cost','claim','reorder','product-source') OR o.kind IN ('order-cost','claim','reorder','product-source')) AND n IS DISTINCT FROM o) INTO changed;
 END IF;
 IF changed THEN UPDATE data_revision SET version=version+1 WHERE id=1; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER notes_insert_revision AFTER INSERT ON notes REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_business_notes_revision();
CREATE TRIGGER notes_update_revision AFTER UPDATE ON notes REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_business_notes_revision();
CREATE TRIGGER notes_delete_revision AFTER DELETE ON notes REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION bump_business_notes_revision();
