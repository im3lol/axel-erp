# Actionable financial warnings and contextual filters

## User-facing changes

- Report warnings are clickable review cards, preserving workspace, seller, period and explicit missing-value conditions.
- A metric drilldown shows only relevant blockers. Gross Sales does not inherit unrelated product-cost or settlement warnings; Net Profit retains its dependencies.
- Missing contribution count has a one-click “show only these records” action. Each contribution exposes ASIN, missing-value reason and an exact source-record link.
- Lifecycle quality entries now link by stable source record ID. The ID is an optional hidden column/filter and does not affect global text search. Scope checks still run before filtering.
- Quick filters cover account, issue type, component, amount/cost status and other view-specific fields. Facet counts reflect the applied search and other field constraints; selected zero-count values are preserved.
- Preset shortcuts compose with existing filters, replacing only their own fields; they can be toggled off. Date/account/independent rules persist. OR expressions are not silently rewritten by shortcuts or batch matching.
- Added report shortcuts for unknown/known contributions, positive/negative/confirmed-zero values; quality shortcuts for missing costs, missing sale amounts, ASIN conflicts, settlements, returns and disposal review.
- Exact batch matching accepts up to 100 unique ASIN/SKU/FNSKU/order identifiers, one per line, while retaining other conditions.
- Existing saved views, advanced multi-value filters, CSV scope, notification restrictions and shared-view parameters remain in use.

## Implementation and verification

- Search normalization runs once per request; facet and preset counts reuse the searched set.
- No financial formula, historical cost, source record or credential was rewritten.
- 56 web tests passed (55 in the full suite plus the added report shortcut integration case).
- 15 targeted API unit tests passed; report journey integration passed in disposable PostgreSQL, including search/facet/preset count agreement, exact source IDs and cross-account isolation.
- Read-only production link audit: 19 actionable warnings and 88 missing-contribution source links, zero count/target mismatches, across both accounts and workspace totals for November 1–12.
- API/worker/web images rebuilt for Docker deployment. Browser visual QA remains unavailable under the existing browser access restriction; DOM tests are not rendered layout verification.

Counts in the report explanation remain for the entire selected metric/period. Table filters narrow the underlying records without rewriting the reported metric; the page states this distinction explicitly.
