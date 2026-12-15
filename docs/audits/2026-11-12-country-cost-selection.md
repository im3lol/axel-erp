# Product costs by country and explicit selection

Products in inventory, reorder, and Google Sheets cost tables expose a **تكاليف البلدان** action. It reads every source row for the selected seller and ASIN, displaying country, Office Price in EGP, original price/currency when supplied, SKU, and source tab/row. Missing values remain distinct from zero. Countries represent purchasing references, not Amazon selling marketplaces.

The owner can select automatic resolution, one country, or a manual EGP unit cost (up to six decimal places). Automatic mode retains the existing unique-cost rule. A country must have exactly one distinct known cost; ambiguous/missing references never silently fall back to another country. Country selection follows later sheet prices. Manual costs and notes survive sheet replacement and can be reused after switching modes.

`008_product_cost_policies.sql` stores policies independently of imported rows, keyed by seller and ASIN, with workspace/account constraints and append-only selection history. Reads are scope checked; saves require owner privileges, expected policy version, and a source fingerprint. Concurrent edits produce an explicit conflict. No production choices are seeded on deployment.

Before a selection changes, known unfrozen order/reimbursement costs for that seller/ASIN are preserved using the existing immutable cost notes. Already frozen values remain unchanged. Current inventory and unresolved/new lines use the new selection. This is a current acquisition-cost reference, not historical lot allocation or a claim of certified financial profit.

Sheet import and cost selection use compatible transaction locks. Transaction-local derived reads do not publish uncommitted data into the shared cache. Policy changes advance the data revision. Cost conflict diagnostics and the sheet table's selected-cost column use the saved policy rather than assuming all differing country costs are unresolved.

Validation: 34 domain tests passed; existing web suite plus cost-editor DOM tests passed (manual zero, scope, readonly, stale response, unsaved edit, table action and Escape). Dedicated PostgreSQL integration tests passed on disposable databases, covering migration, persistence through source replacement, source/version conflicts, concurrent saves, frozen costs, owner restrictions, and workspace isolation. Existing scope integration suite also passed. Docker API/web builds succeeded. Browser visual inspection was not performed.

Pre-migration PostgreSQL/key backup job 613 completed. Production source data and cost choices were not edited for testing.

Deployment: migration 008 applied; API, worker and web recreated, API/web/database healthy. A read-only production check returned both US and Germany references for one ASIN, in EGP, with zero seeded selections. Before/after fingerprints of cost fields for 25,526 orders and 508 reimbursements matched. The inventory fingerprint changed while the source revision advanced from 9627 to 9630, so it is not presented as an unchanged-data comparison. Disposable test database/container/network were removed.
