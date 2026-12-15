# Release verification · 2026-11-02

- Trial import: 85,188 business rows; all 12 imported tables matched row counts and canonical SHA-256, encrypted setting decrypted successfully.
- Final import after stopping legacy: 85,190 business rows, 24,122 notes, 3 users, 2 retained sessions, 105 uploads, 629 notifications, 13 sync runs, 190 sync log entries, 382 report checkpoints and 2 account summaries. All 12 tables verified; no business row lacks account provenance.
- Derived business rows and financial metrics reconciled separately for Axel, Novena and their aggregate against the stopped SQLite source.
- Seven automated tests passed: real PostgreSQL workspace/account isolation across reads, writes, exports, notifications, settings and jobs; membership/finance permissions; transaction rollback; parsing/date/calculation tests; mock Amazon full/recent ingestion, durable report reuse, shipment continuation and 429/503 retries.
- Live API smoke: 68 checks passed over all 13 table views, report/overview/status/admin/upload/notification endpoints in aggregate and each account. Both requested owner identities logged in successfully.
- Backup trial restored into `axel_restore_trial`; final production backup restored into `axel_restore_final` with 85,190 business rows and both Amazon credential sets successfully decrypted. Master-key copy matched byte for byte.
- Nginx, API and PostgreSQL health passed. Worker heartbeat active; the first live periodic job completed for both accounts and the full-history job resumed from preserved checkpoints.
- Tabler 1.7.3 RTL interface visually checked on preview port 3100, including account scope, orders table, credentials flags and 390px mobile layout. Browser policy denied port 3000 visual verification; final production was checked through HTTP/API and uses the same built web image. No browser workaround was used.
- Local endpoint: http://localhost:3000. Current existing Cloudflare tunnel: https://persian-alto-inns-transit.trycloudflare.com (health confirms PostgreSQL). Random URL is temporary.
- Previous code archived at `legacy/sqlite-v1`; original volume and image retained. The old application container remains stopped.

Live synchronization continues changing row counts after these import/backup checkpoints. Historic settlement coverage and missing product costs remain explicit data limitations; migration does not invent missing Amazon records.

## Docker project consolidation

Cloudflare now runs as `axel-erp-tunnel-1` on the same Compose default network, targeting `web:3000`. Removed the stopped legacy application container, old tunnel container and empty legacy network. Retained the legacy SQLite volume and archived source for recovery. `docker compose ls` now lists only `axel-erp`. The replacement public URL is https://forums-pac-operational-hosts.trycloudflare.com; both local and public health checks confirm PostgreSQL after removal of the old containers.

## English digits, scope picker and company LAN

- Number formatting now uses `en-US`; Arabic Cairo timestamps explicitly use Latin digits. Numeric/date inputs use English language hints.
- Replaced the native single-workspace select with a custom searchable workspace/account picker. Two DOM tests passed against synthetic data: open/close, search, account/workspace selection, keyboard focus/Escape, outside click, empty search and number/date formatting. These are unit interaction checks, not production browser automation.
- Eight API/domain/Amazon tests passed, including HTTP/HTTPS cookie behavior; both real owner login and subsequent `/api/me` succeeded through the LAN hostname and public HTTPS origin. LAN cookies omit `Secure` for HTTP; the public HTTPS cookie retains `Secure`.
- Verified new assets are served by the running web image. Web listens on TCP 3000 for LAN access; PostgreSQL remains unpublished.
- After user approval of Windows elevation, `tools/network/Enable-Lan.ps1` completed successfully at 2026-11-02T10:06:54Z. Rule `AxelErp-Lan-Web` allows inbound TCP 3000 only from `LocalSubnet` on Private/Domain profiles; completion record is in ignored `storage/network/lan-firewall.json`.
- Verified http://DESKTOP-BJADPLU:3000/healthz and http://192.168.68.106:3000/healthz from the server. Cross-device hostname resolution/network isolation still needs a colleague-device check; no router/DNS access is available.
- Vercel reverse proxy was discussed as an option; no Vercel deployment or infrastructure change was performed.

## Smart filters and analytics

- All 21 business/financial/administrative tables now use a shared validated filter API and frontend controller. Search, AND/OR, category multi-select, text operators, signed numeric/date ranges, empty/nonempty, named local views, sorting and pagination are available as appropriate to the table.
- Analytics and CSV reuse the same full filtered rows before pagination; workspace/account and owner/finance guards run before metadata/results. Upload and synchronization history are no longer restricted to the old 100/20-row UI limits.
- Eleven backend/domain/integration tests and four frontend interaction tests passed. Coverage includes unknown versus zero, negative values, Cairo midnight, real date validation, OR isolation, full-result chart aggregation/export, source uniqueness, cancelled order exclusion, mixed order statuses, saved filters/chips/reset and stable search focus. CSV tests confirm negative numeric strings stay numeric while formula-like text is escaped.
- Live API smoke passed 76 typed equality/missing checks across all 21 views with their actual scoped data; all views returned filter metadata. Sixteen business/report views expose relevant charts, while administrative tables remain focused on audit operations.
- Browser review passed on the company hostname: orders time series, status distribution, top SKUs, last-30-day plus Shipped combined filters (1,231 matching rows at review), shared result/export parameters, mobile filter layout at 390px, and financial reports with explicit unknown profit/cost values. Viewport override was reset after checking. Browser console showed no errors during the chart review.
- The final chart build labels the current partial period «جارٍ» and isolates date/identifier/negative-number direction in RTL. Saved filters remain local to the browser/user/scope/table; no new database migration is needed.

## Notification menu and sound

- Added the header bell dropdown, unread badge, All/Unread tabs, read-one/read-all controls, scoped recent feed, retry state, and full-history link. The sidebar and full-page counters are synchronized.
- Polling is managed by one lifecycle-aware controller every 10 seconds, with timeouts/reconnect recovery and stale-scope response rejection. Existing history stays silent; first-new-event and repeated-poll behavior are explicitly tested.
- Added a local two-tone Web Audio cue, user-gesture unlock, per-user mute preference and explicit preview control. Mock audio tests verify resume, oscillator scheduling, mute and preview behavior; physical speaker audibility was not asserted.
- Eleven backend/integration tests passed, including scoped unread/since/limit queries, new-event metadata and independent per-user read status. Nine frontend tests passed, including the real app shell mounting the populated dropdown and stopping polling on logout.
- Live API verification returned 10 recent entries per workspace/Axel/Novena scope with correct unread counts and zero replay alerts at an unchanged watermark. No production notifications were marked read or fabricated for testing.
- Browser automation could not bind the existing tab because its browser integration reported `browser.user is unavailable`. Actual app-module DOM tests and live HTTP/API verification were used; no alternative browser/control workaround was used.
