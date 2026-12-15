CREATE TABLE product_cost_policies (
 account_id uuid NOT NULL REFERENCES amazon_accounts(id),
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 asin text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('auto','country','manual')),
 country text NOT NULL DEFAULT '',
 manual_cost numeric(18,6) CHECK(manual_cost>=0 AND manual_cost<=1000000000),
 manual_note text NOT NULL DEFAULT '',
 version integer NOT NULL DEFAULT 1,
 updated_by bigint REFERENCES users(id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,asin),
 FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id),
 CHECK(mode<>'manual' OR manual_cost IS NOT NULL),
 CHECK(mode<>'country' OR country<>'')
);
CREATE INDEX product_cost_policy_scope ON product_cost_policies(workspace_id,account_id);
CREATE TABLE product_cost_policy_history (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id uuid NOT NULL REFERENCES workspaces(id),
 account_id uuid NOT NULL REFERENCES amazon_accounts(id),
 asin text NOT NULL,
 before_state jsonb,
 after_state jsonb NOT NULL,
 changed_by bigint REFERENCES users(id),
 changed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,account_id) REFERENCES amazon_accounts(workspace_id,id)
);
CREATE INDEX product_cost_history_lookup ON product_cost_policy_history(account_id,asin,id DESC);
CREATE TRIGGER product_cost_policy_revision AFTER INSERT OR UPDATE OR DELETE ON product_cost_policies FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision();
