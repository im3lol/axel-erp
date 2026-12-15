# Financial calculation and missing-data review — 2026-11-12

## Scope and evidence

Reviewed the stored Amazon reports, Google cost mapping, account isolation, frozen costs, dashboard/goods/monthly calculations, detail contributions and chart aggregation. This checks the imported data and arithmetic; it does not certify missing Amazon statements, purchase invoices or historical acquisition costs. No source amounts or historical cost notes were overwritten to make totals appear complete.

Read-only audit: `node tools/migration/audit-financials.cjs` in the API runtime. It compares each numeric dashboard/goods metric with its contributing records for each seller across current month, previous month and full imported order history. On 2026-11-12: **294 checks, zero mismatches** after correction. Null totals remain explicitly incomplete. This is arithmetic reconciliation, not an independent bank reconciliation.

## Corrections

- Blank order sale amounts stay unknown in totals, details, charts and monthly reports instead of silently contributing zero. Genuine zero amounts remain valid.
- Completeness follows the inputs of each metric. Missing return, reimbursement and shipment costs now affect their dependent totals; unrelated gaps do not erase valid totals.
- Cash reimbursement cost uses cash-reimbursed quantity. Inventory reimbursements are not also charged as acquisition cost against cash income.
- Damaged, unreimbursed returns with missing cost remain visible in the loss list instead of disappearing as zero losses.
- Invalid/negative frozen cost values are rejected as confirmed cost; existing valid historical values are preserved. Current cost resolves by ASIN within each seller. SKU/FNSKU can identify an ASIN but do not select its cost; the Amazon stock ASIN takes precedence for reused SKUs. Different known prices for the same ASIN remain unresolved, and equal prices remain valid.
- Settlement coverage now exposes gaps between imported statement periods, not just first/last dates.
- Added **النواقص ومراجعة الأرقام** under financial reports, with links from overview/report summaries. It groups issues by seller/SKU, distinguishes period data from current stock/reference data, links to affected records and original sources, and supports full-history review.
- Date changes also update an existing report deep link so a previous URL period does not override the newly selected dates.

## Remaining source data at audit time

| Scope | Axel | Novena |
|---|---:|---:|
| November noncancelled order lines missing confirmed ASIN cost | 0 | 2 |
| November noncancelled order lines missing sale amount | 9 | 11 |
| Current stock SKUs missing cost | 2 | 8 |
| All imported noncancelled order lines missing cost | 326 | 699 |
| All imported noncancelled order lines missing sale amount | 210 | 350 |

November settlement coverage ends at 2026-11-11 10:55:26 UTC for Axel and 2026-11-10 12:33:38 UTC for Novena. October settlement coverage is complete, but October still has missing order inputs. The sheet has one missing cost and three duplicate SKU rows from the earlier import. The issue screen reads current values; counts can change after synchronization.

Do not invent sale amounts, infer missing fees as zero, or replace frozen historical costs with today's sheet cost. The owner explicitly clarified that ASIN, not SKU, is the cost reference because SKUs change. This resolved 359 historical order lines, including 4 November lines. Remaining November missing cost: Novena ASIN B08LJWH2DJ (2 lines). Conflicting source costs: Novena B0CRYX3FCZ and B0D76YGKPF. Valid existing frozen order costs remain unchanged. Current source Office Price is in EGP, read from evaluated master-sheet values for all countries.

## Validation and deployment

- 16 domain tests passed, including missing-vs-zero values, cost dependencies, seller isolation and cash/inventory reimbursements.
- 10 focused API unit tests passed for safe aggregation, quality links, coverage gaps, cost presentation and report contribution reconciliation.
- Report journey, order detail and workspace isolation integration tests passed in isolated disposable PostgreSQL test databases, with no production credentials or volumes attached.
- Existing web suite passed; additional quality-page link/history checks and affected app navigation tests passed.
- The order-detail test used a text search for `9000` over the entire response, accidentally matching freshness interval `900000`. Replaced it with assertions on the related reimbursement/transaction amounts and order IDs.
- Backups 567 and 570 completed before the respective calculation and ASIN deployments. API/worker/web were deployed and healthy. 426 newly resolvable order/reimbursement cost notes were saved using the current reference; all 24,401 previously saved notes were compared and remained unchanged. These captured reference costs are not independently verified historical purchase invoices.
- Post-deployment audit repeated all 294 checks without mismatches. All 31 November order/stock issue links returned the same scoped record counts as their issue rows. The quality center contains 37 groups at this snapshot, including two conflicting ASIN groups.
- Visual browser review remains unverified in this chat; DOM tests do not substitute for visual inspection.
