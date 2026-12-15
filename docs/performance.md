# Data loading performance

Measured on the existing Docker host on 2026-11-11 (roughly 92,000 source records, including 25,404 order lines). Values below are local authenticated API request times, not full browser rendering or an internet latency guarantee.

| Request | Before | After |
|---|---:|---:|
| Overview, first measured request | 4,613 ms | 131 ms |
| Overview, next request | 1,897 ms | 103 ms |
| Orders, repeated request | 207 ms | 172 ms |
| Inventory, prepared data | — | 18 ms |

The worker was synchronizing while these measurements were taken. An actual change to business records still invalidates calculated data; the following request can take longer while rebuilding it. Startup now prepares the default workspace's calculated data before the API starts accepting traffic.

Root causes addressed:

- Sync checkpoints in `notes` used to invalidate every calculated view, even when no business records changed. Migration 005 ignores operational checkpoints and empty statement writes. Business note edits and actual row changes still invalidate immediately. Frozen-cost batches bump the revision once per statement.
- Concurrent requests previously started separate full-store loads. They now share pending source and per-scope calculation promises. Cache entries are replaced on revision/day changes; failures are evicted. Scope keys retain complete account sets.
- Financial account columns now reuse the already calculated account-isolated rows rather than rebuilding all business joins separately for each seller.
- Derived table projections and filter metadata use weak caches tied to calculated data, avoiding repeated row copying and option counting without retaining obsolete revisions.
- Sorting converts each sort value once and reuses an Intl collator; Cairo timestamp conversion reuses its formatter.
- The overview starts its chart request in parallel and asks for six activity entries instead of 100. Table requests after initialization omit unused filter metadata.
- Nginx compresses JSON, JS and CSS. The main Tabler stylesheet transferred 114,082 bytes compressed versus 686,282 bytes uncompressed on the LAN (~83% less). Docker web base images are pinned for reproducible builds.

Validation: PostgreSQL integration tests cover concurrent calculation reuse, operational/no-op revision stability, frozen-cost batch revisions, immediate business edit invalidation, existing financial values, exact notification targets and workspace/account isolation. Eleven frontend DOM tests and eleven domain/filter/session tests pass. Backup job 281 completed before the production migration. API, web and database health checks pass after deployment. The existing worker synchronization was allowed to continue during the API/web deployment.

This change retains server-side pagination, filter correctness and full-result chart/export calculations. It does not replace these with filtering only the visible page or conceal loading with fabricated data.
