CREATE OR REPLACE FUNCTION infer_upload_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.account_id IS NULL THEN
  SELECT a.id,a.workspace_id INTO NEW.account_id,NEW.workspace_id FROM amazon_accounts a
  WHERE NEW.filename='API '||a.name OR NEW.filename='API '||a.name||' settlement' LIMIT 1;
  IF NEW.workspace_id IS NULL THEN NEW.workspace_id='00000000-0000-4000-8000-000000000001'; END IF;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS upload_account ON uploads;
CREATE TRIGGER upload_account BEFORE INSERT OR UPDATE ON uploads FOR EACH ROW EXECUTE FUNCTION infer_upload_account();
