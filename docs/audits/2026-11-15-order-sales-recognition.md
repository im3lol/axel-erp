# Amazon sales recognition, with SellerCtrl as a read-only reference

Reviewed `F:/Ctrl ERP/AGENTS.md`, README, architecture notes, `lib/erp/amazon-import.ts`, `app/actions/erp/amazon-import.ts`, and related settlement/order code. No files, dependencies, services, or data in SellerCtrl were changed.

SellerCtrl reads `item-price` as the line total, divides by quantity for unit price, groups by order, skips cancelled/zero-quantity lines, and posts invoices only after shipment; pending orders remain drafts. Its import path is workbook-based. AXEL retains its existing Amazon Reports API ingestion; it does not take transaction sale prices from product sheets/listings. SellerCtrl's conversion of missing numeric input to zero was deliberately not copied.

AXEL now classifies every imported line:
- Shipped item: recognized sale. A shipped order without item status remains compatible with older reports; shipped substatuses are supported. A shipped item in a partially shipped order is recognized independently.
- Cancelled order **or item**: excluded, including cancelled items inside shipped orders.
- Pending/unshipped/shipping item: visible, but excluded until an Amazon update confirms shipment.
- Explicit `Non-Amazon` channel: visible separately, outside Amazon marketplace sales. This is an AXEL channel rule, not a feature claimed to exist in SellerCtrl.
- Zero quantity: excluded.
- Unknown/conflicting state: visible for review and blocks certification of dependent totals instead of silently becoming zero.

One domain rule drives sales, product cost included in sales, sold units, reports, breakdowns, analytics, missing-data counts, and order-detail summaries. Refund matching only deducts against recognized sales; unmatched refunds remain visible as financial review issues. Current acquisition costs and immutable historical order-cost notes are retained. This change preserves the existing product-sales basis and separate shipping/tax/discount display; it does not implement SellerCtrl's full invoice or double-entry accounting cycle.

UI adds sale treatment, reason, item status, channel, unit sale price, and Amazon source. Quick filters/presets distinguish shipped sales, pending, cancelled, Non-Amazon, and state review. Existing cancellation filters remain available. Missing-sale/cost actions target actual recognized sales.

Validation:
- 39 domain tests passed, including partial shipment, cancelled item, real zero vs absent amount, unknown state, seller isolation, frozen costs, and excluded-order refunds.
- Web suite passed after restoring the status quick filter alongside the new treatment/channel controls.
- Nine report/cost/filter unit tests passed.
- Three disposable PostgreSQL integration suites passed: new sales journey (including pending→shipped updates), existing report journey, and existing order-detail/scoping tests.
- Read-only production preview for 2026-11-01 through 2026-11-12: 957 imported lines = 773 recognized sale lines, 159 cancelled, 19 Non-Amazon, 6 pending. Recognized sales: 798 units and EGP 1,873,025.23 in product line value. Zero missing sale amounts or acquisition costs among recognized lines for this period. The former 20 missing-price warnings comprised 19 Non-Amazon and one cancelled item.
- 134 non-null report totals reconciled to their underlying contributions across all accounts and individual sellers, with zero mismatches. Net profit remains uncertified due to separate financial/lifecycle completeness checks.

Pre-deployment cost-note baseline: 25,000 immutable notes. Backup job 631 requested before deployment. No raw Amazon records were deleted or overwritten to make these figures complete. Preview audit artifacts remain in ignored `storage/audits/`.

Deployment completed: backup 631 succeeded; API, worker and web recreated; API/web/PostgreSQL healthy. Post-deployment report returned the preview's sales and units, with zero missing sale prices, acquisition costs, or recognition issues for the selected period. Count and digest of all 25,000 frozen cost notes matched before and after. Remaining net-profit blockers: settlement coverage gaps in both accounts, estimated return deductions without confirmed refund movements, and disposal cost reconciliation. Browser visual QA was not performed. Disposable test database/container/network were removed.
