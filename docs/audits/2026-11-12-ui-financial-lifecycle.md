# UI and financial lifecycle corrections — 2026-11-12

## Delivered

- Unified navy/indigo theme, neutral content surfaces and readable muted text. Kept semantic warning/success/error colors. Charts use the same accent family.
- Workspace picker separates workspace context from the current account; larger searchable account options, selected state, keyboard navigation and viewport positioning. Supported browsers use a manual popover to escape sidebar clipping; other browsers retain the fixed panel fallback.
- All operational tables use explicit column tracks, wrapping cell containers and separate link/action widths. Long quality-center instructions cannot paint over adjacent links. Text remains available in row details; narrow screens scroll horizontally, with the first column unfixed below 600px.
- Overview explains why profit is unapproved and links to affected records. Known contributions are displayed separately and explicitly are **not certified net profit**.

## Financial changes

- Return matching uses seller partition, order and resolved ASIN, preserving original frozen cost when unambiguous. Multiple original order lines use weighted unit sale amounts rather than the first line alone.
- A reimbursement for the same ASIN on another order no longer closes a claim. Multiple return events, unsupported reasons, unknown amounts or excessive compensated quantities require review rather than duplicating or guessing allocations.
- Partial compensation retains the uncompensated units and cost in losses. Inventory and cash compensation are separate. Inventory compensation still requires movement/cost reconciliation before profit approval.
- Reversal linkage uses original reimbursement ID and matching product. An unambiguous warehouse reversal inherits original cost/impact; contradictory quantities or missing originals remain review items. Order details include reversals associated through this linkage.
- Refund transactions match return deductions by order and ASIN even when SKU changes, avoiding the additional estimated deduction. Estimated physical-return deductions remain explicitly unapproved until actual refund transactions are available.
- Removal rows now include account, resolved ASIN, reference cost values, movement match status and treatment notes. Movement linking requires an explicit reference; product similarity alone is insufficient. Removal report fees are informational and are not added a second time to settlement expenses.
- Unposted disposal costs, refund estimates, missing original orders, excess returned quantities and unresolved reimbursement adjustments appear in the quality center and block certified net profit.
- Customer-damaged disposition alone no longer automatically labels an Amazon claim. Warehouse/carrier evidence is distinguished; eligibility still requires review.

## Remaining evidence gaps

The inspected production snapshot contains 15 disposal rows awaiting cost reconciliation (7 Axel, 8 Novena), and 15 estimated return deductions in November without matching refund transactions (6 Axel, 9 Novena). Existing missing sale/cost values and settlement coverage gaps also remain.

All 998 imported VendorReturns movements have blank reference IDs. Therefore **no real removal-to-movement matches were asserted**. Resolved product identifiers and reference values are available, but stock movement attribution needs better source evidence. Do not mark these rows reconciled using ASIN alone.

This change does not create a journal-posting workflow, bank reconciliation, receipt confirmation for inventory returned from Amazon, or a final disposal-cost allocation. Those items require source evidence and an explicit posting/review workflow. The system shows their incompleteness instead of declaring the financial cycle closed.

Reference: [Amazon FBA report fields](https://developer-docs.amazon/sp-api/docs/report-type-values-fba) distinguish cash/inventory reimbursement, original reimbursement reference, removal request quantities and removal shipment tracking. Shipment detail excludes disposed items.

## Verification and deployment

- Domain: 31 tests passed (30 full-suite tests plus the added frozen-cost reversal case).
- Web: 53 tests passed, including picker interaction, quality-cell structure, theme syntax/contrast and honest incomplete-profit presentation.
- API: 10 targeted unit tests plus order-detail and report-journey integration tests passed. Integration tests used disposable, internal-network PostgreSQL databases, never production. Test container and network removed afterward.
- Production read-only audit: 294 component/metric comparisons, zero mismatches. This is consistency verification of the implemented formulas, not independent invoice/bank certification.
- Rebuilt and deployed API, worker and web. PostgreSQL data and stored credentials were not rewritten by these changes. Verified health endpoint and deployed theme hash.
- Browser visual QA remains unperformed because of the previously enforced browser access restriction. Layout implementation and DOM tests do not substitute for a rendered desktop/mobile check; user-provided screenshots informed these fixes.
