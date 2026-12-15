# Smart filters and charts

## Coverage

All 21 data tables use the same validated filter pipeline: inventory, orders, returns, refunds, claims, losses, reimbursements, expenses, shipments, ledger, reorder, removals, transactions, profit report, goods report, monthly report, uploads, users, synchronization jobs/logs, and notifications. Administration/connection/account forms without tabular data retain their existing controls.

The pipeline loads only records authorized by workspace/account scope, validates filters against the table's public column definitions, filters the full scoped dataset, calculates analytics, sorts, and only then paginates. CSV exports reuse the identical predicate. An OR condition never expands the authorized scope. Administrative user access and finance permissions are enforced before filter metadata or results are returned.

## User controls

- Full-table keyword search across displayed fields and localized labels.
- AND (all) or OR (any), up to 20 typed conditions.
- Text: exact/unequal, contains/excludes, starts/ends, multiple values, empty/nonempty.
- Categories: searchable scoped values with counts, multiple selection, and exact manual values. Search reaches all scoped values, not only the initial suggestions.
- Numbers: signed values, equality/inequality, inclusive min/max ranges, missing/nonmissing. Zero is distinct from unknown.
- Dates: real calendar validation and inclusive day ranges. Administrative timestamps use the Cairo calendar; date-only business fields preserve the report's cleaned date. Monthly rows are compared as month starts.
- Table-specific quick presets: recent periods, cancelled orders, missing costs, low/zero/damaged stock, missing shipments, open claims, unread notifications, pending users and failed jobs.
- Removable active-filter chips, reset, selectable page sizes and column sorting.
- Applied filters persist per user/workspace/account/table on that browser. Up to 10 named views can be saved on that device; they are not shared server-wide.

The global workspace/account picker always remains the authorization boundary. Financial reports additionally retain their global period selector; advanced filters on those reports select computed metric rows and numeric/account columns, rather than recomputing a different accounting formula.

## Charts and accuracy

Chart.js is bundled locally (no CDN runtime). Charts, KPI cards and table/export use the same full filtered dataset, independently of page size. Choose automatic, daily, Monday-based weekly or calendar-month grouping. Charts offer tooltips, legends, line/bar variants and an accessible expandable data table. Current partial periods are marked **جارٍ**; rows without usable dates are counted in a chart note, never assigned invented dates.

- Orders: distinct seller/order IDs, noncancelled units and order value, time trend, order status distribution and top SKUs. Multi-line orders are deduplicated; mixed statuses have their own category. Order value is not settlement revenue or net profit.
- Inventory/reorder: current stock, account distribution and top SKUs. Stock value remains unknown if a stocked product lacks a known cost. These are current snapshots, not historic stock.
- Returns/refunds/claims/losses/reimbursements: period movement and reason/category/status breakdowns.
- Shipments: time movement, status breakdown and sent/received/in-transit/missing quantities.
- Ledger and transactions: signed movements; negative values are preserved.
- Finance/goods/monthly: compatible metric comparisons and monthly net-sales trends. Unknown profit/cost remains null rather than becoming zero. Existing settlement coverage warnings remain visible.
- Overview: order trends for its selected period and scope.

Operational audit/user/upload/notification tables have smart filters without decorative charts.

## Implementation

Backend modules: `reports/filtering.js`, `datasets.js`, `analytics.js`, `presets.js`, `metrics.js`. Frontend: `components/smart-filter.js`, `components/charts.js`, shared `pages/table.js`. No schema migration is required.

API: `GET /api/views/:name` and `/export`, with `q`, JSON `filters={match,rules}`, `sort`, `dir`, `page`, `pageSize` and optional chart `bucket`. Category suggestions use `/options?field=...&optionQ=...`. Fields/operators, values, real dates, ranges and input sizes are validated; arbitrary SQL/column names are rejected. CSV string cells that could execute spreadsheet formulas are escaped.

Tests cover typed predicates, unknown versus zero, negative values, Cairo midnight boundaries, invalid dates/fields/operators, combined conditions, full-result aggregation/pagination/export consistency, permissions/account isolation, UI rule editing, saved views, chips, reset and search focus.
