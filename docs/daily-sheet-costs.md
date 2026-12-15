# Daily Google Sheets cost refresh

Google Sheets now refreshes once per **Africa/Cairo calendar day**. The Docker `sheets-worker` checks immediately on startup and every 30 seconds. If today's successful read already exists in PostgreSQL, it skips the read and notification. If the computer was off at midnight, the first subsequent startup catches up once. Reading is controlled by the workspace's Google connection enabled flag and valid existing credentials; it does not depend on a long Amazon report job finishing.

`sheet_daily_sync` persists attempts, last success, retry time and safe failure text per workspace. A PostgreSQL advisory lock serializes scheduled/manual requests. Manual “تحديث من Google الآن” can force a read; successful manual reads also satisfy that day's schedule. Amazon full-sync requests use the same daily guard. Failure rolls back the imported products and cost changes, preserves previous data, emits an error notification and schedules retry after 15 minutes.

Each successful sheet snapshot replaces the scoped current product reference, then recalculates saved order and reimbursement unit costs using the current selected ASIN cost within that seller. Country/manual selections remain authoritative. This deliberately updates historical report calculations as requested; it is no longer an immutable historical-cost policy. Every changed saved value is retained in `cost_refresh_history` with its prior/new amounts, scope, ASIN, timestamp and source/selection metadata. Missing or ambiguous current references leave saved values untouched and are counted as unresolved in the sheet page. No missing cost is converted to zero; an explicit valid zero remains valid.

A successful read emits an in-app notification even when no cost changes. The notification opens the Google Sheets cost page, and records changed order/reimbursement counts and unresolved counts. The sheet page explains the schedule, historical revaluation and any read failure. Opening an individual cost choice still preserves historical values until the next sheet refresh, when the current selection is applied.

## Deployment verification: 2026-11-15

- PostgreSQL backup job **659** completed before migration/revaluation.
- Migration `011_daily_sheet_costs.sql` applied; API, web, existing workers and dedicated sheets worker deployed.
- First live refresh read **1,493** product rows and changed **20,185** order lines and **445** reimbursement costs. **4,082** saved costs were unchanged; **1,478** records with unavailable/ambiguous current references retained previous costs for review.
- Order `402-0289865-2002769` / ASIN `B01D93Z9ZA` now uses **778.4568 EGP**, displayed as **778.46**, with an audit entry preserving previous **788.706**.
- In-app notification **1623** recorded the successful update. A second same-day scheduled call skipped and did not add another product notification.
- Isolated PostgreSQL tests covered corrected costs, seller isolation, selected-country/manual policies, unresolved reference preservation, audit records, Cairo midnight, same-day idempotence, rollback and retry. Google credential/paused-connection and cost-presentation tests passed. The web test suite and both builds passed. Temporary test database/container/network removed; API and web health verified.
