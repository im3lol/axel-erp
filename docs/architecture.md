# Architecture

## Runtime boundaries

`web` is Nginx serving locally packaged Tabler RTL and ES module pages. It proxies `/api/*` to `api`; no CDN dependencies. The right sidebar groups operations, returns/settlements, finance and administration. Scope stays visible in the sidebar, breadcrumb and page badge.

`api` provides authenticated HTTP modules. Business calculations and parsers live in `packages/domain`, without HTTP or SQL. Repositories use async `pg` and a bounded connection pool. Transactions use one client via AsyncLocalStorage. No SQLite runtime or synchronous PostgreSQL bridge is used. The integration retains a small async parameterized SQL facade.

`worker` polls persistent PostgreSQL jobs. An advisory lock prevents competing Amazon workers; tasks are claimed with `FOR UPDATE SKIP LOCKED`. API requests enqueue work and remain responsive during report retrieval. Progress/checkpoints survive restarts, interrupted tasks are marked, and a heartbeat reports availability. One Amazon task runs at a time because provider quotas and integration run state require serialization. Scale API processes independently; parallel workers require per-account quota coordination first.

`db` is PostgreSQL 17 with persistent `postgres_data`. `migrate` applies versioned SQL before API/worker startup. `backup` handles `pg_dump` independently of Amazon jobs.

## Workspace and account model

`workspaces` → `amazon_accounts`. `workspace_members` grants member access; owners access all workspaces. Workspace selection aggregates only its accounts. Account selection verifies ownership by that workspace. Empty workspaces return empty results, never unrestricted queries.

`rows`, `uploads`, `notifications` and `jobs` have `workspace_id` and `account_id`, with composite foreign keys rejecting mismatched pairs. Raw reports live in JSONB; identities, provenance, uniqueness and indexes are relational. Import keys include the account to prevent SKU/order collisions. Account names remain globally unique while legacy keys reference names; renaming or moving populated accounts is not exposed.

Reports calculate the selected aggregate and each account independently, so new account names need no hardcoded frontend columns. Mutations verify target-row scope before writing. Google product replacement stays within its workspace and rejects foreign-account rows. Credentials are not returned to the browser; admin responses contain configured flags only.

## Integrity and extension

`notes` retains source checkpoints, frozen order costs, and claim/reorder notes; keys contain account or row identity. `amazon_reports` retains reusable report/document IDs. `sync_runs` and `sync_logs` preserve history. `account_summaries` is recomputable. A database revision invalidates calculated caches across processes after writes.

Original calculation logic is preserved. Missing costs stay unknown; net profit also requires continuous settlement coverage. Amazon retention can leave unavailable historic fees. Product data currently includes an imported Google Sheets snapshot; automatic reading needs a shared sheet and configured service-account key.

AES-256-GCM settings remain in PostgreSQL; the original master key stays in `app_keys` with mode 0600. Backups include the key: a dump alone cannot recover encrypted credentials.

Add features under API modules, pure calculations under `packages/domain`, frontend pages under `apps/web/src/pages`, and schema changes as new SQL migrations. Do not edit applied migrations. Report calculations currently rebuild source data in memory; for very large datasets introduce SQL aggregate projections/partitions and reconcile them against the domain package before switching.

## Direct order stream

`orders-worker` runs separately inside the same Compose project so long report jobs cannot delay Orders API updates. PostgreSQL stores a rate budget, bounded pagination window, cursor, normalized non-PII snapshots and pending price retries. Account advisory locks serialize direct and report imports. Reports cannot overwrite API-owned orders; frozen cost keys and original row IDs are preserved. See [direct orders](direct-orders.md).
