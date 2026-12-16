# Google Sheets product costs

The sidebar page **جدول تكاليف Google Sheets** (`#sheet-costs`) shows the linked product table within the selected workspace/account. Smart filters, US/UK shortcuts, sorting and CSV export apply to the complete scoped dataset. Each row links to its actual position in the master sheet.

Country coverage includes every origin in the master tab, including Germany and Japan (27 and 9 rows respectively in the verified 2026-11-12 snapshot). Country shortcuts include these origins and any additional countries returned by the scoped status endpoint. Germany/Japan have Arabic display and search labels while stored values stay `Germany`/`Japan`. All origins use the evaluated Office Price in EGP; no additional conversion or guessed source-tab currency is applied.

Current cost-matching policy, explicitly confirmed by the owner on 2026-11-12: **ASIN within the Amazon seller account**. Changing SKU does not change the matching key. Multiple rows with the same ASIN and the same known cost are usable; different costs for one ASIN require resolution in the source sheet and appear in the financial quality center. Previously frozen valid order costs are retained (see «Order cost rule» below). This supersedes the older first-SKU-row cost rule described in historical import notes below.

Identifier lookup also includes seller SKU/MSKU, FNSKU and the sheet's `sku_sahal` internal code. The account-local alias index uses identifiers from products, inventory, listings, orders, returns, reimbursements, ledger, shipments and removals. These reports contribute identifier associations, never acquisition prices. An explicit ASIN remains authoritative (historical SKUs may be reused). Without ASIN, the available alias sets must have exactly one common ASIN; contradictions or multiple candidates remain unresolved. `identifierBasis` exposes the matching path in report tables. No UPC/EAN/GTIN fields were found in stored reports during this review; no barcode matching is claimed.

Verified source: [Amazon Data Base](https://docs.google.com/spreadsheets/d/1C4K3yhYSnem1gHkHjC1W9en_GeRCjH2EsmKwoqwna04/edit), tab `Master sheet 1.0`. Its VSTACK combines US `All item` and UK `UK NEW SHEET`, plus other origins. The app reads evaluated, unformatted values. The business unit cost is **Office Price, column P, EGP**. Original purchase values are USD for US and GBP for UK; these are separate from final EGP costs. Source formulas are preserved, including differing US/UK carrying calculations.

On 2026-11-02, a read-only Google Drive connector snapshot refreshed 1,460 products: US 1,253; UK 158; other origins 49. Three additional duplicate account/SKU rows remain visible; the first row is used by existing costing logic. One unknown sheet account was resolved from an unambiguous existing SKU in the same workspace. All 23,590 pre-existing frozen cost records were retained unchanged. Backup job 64 completed before import.

This refresh is a **snapshot**, not an unattended connection. At the start of setup on 2026-11-12, the Google service-account private key was absent. An owner can select all workspace accounts, then open **الربط وواجهات API → Google Sheets**, enter the spreadsheet ID/tab and upload the service-account JSON, save, test reading, enable periodic reading, save again, and sync. Keys are stored by the encrypted settings repository. Share the source with the configured service-account email as Viewer. Google reads are read-only; no sheet formulas or permissions are changed by the app.

## Order cost rule (owner decision 2026-12-16)

- **The cost of an order or reimbursement = the product's Office Price (column P, EGP) from the latest sheet read at the moment the order arrives. It never changes afterwards.** The sheet keeps an averaged cost, so later reads change the cost of new orders only.
- A later sheet read only gives a cost to orders that had none (the product had no cost yet). It never rewrites a frozen cost (`applyOrderCosts` counts those as `kept`). Every first-time cost is recorded in `cost_refresh_history`.
- A cost of 0 or empty means "cost not entered yet": the line shows تكلفة ناقصة and is never frozen at 0. An explicit manual cost chosen in «تكاليف البلدان» is the only way to set 0.
- Choosing a country or a manual cost for an ASIN applies to orders that arrive after the choice.
## Conflicting costs for one ASIN (owner decision 2026-12-16)

When one ASIN has two or more different costs in the sheet and no country or manual cost was chosen, **the US cost is the default** (cost basis «Office Price · US (الافتراضي عند اختلاف التكلفة)»). If the ASIN has no single US cost, it stays a conflict (تكاليف مختلفة لنفس ASIN) until a country or manual cost is chosen. An explicit choice always wins.

## Unified integration settings (2026-11-12)

`#integrations?section=google` contains Google Sheets, Amazon accounts, Amazon events and backup tabs. Forms stay mounted across tab switches; saving Google does not reset an Amazon draft. The old `#amazon-events` route opens the events tab, with one sidebar entry for integrations.

The Google panel shows the public Cloud Project ID, service-account email, saved-key status, periodic-reading state and last stored snapshot separately. It includes project-specific Console links and JSON upload (64 KB limit); the draft key stays in memory only and is cleared from the form after successful save. Invalid replacement files block saving until corrected. Settings are encrypted using the existing AES-256-GCM repository and Docker key volume; responses return public metadata only.

Saving with `enabled:false` supports testing before activation. The read test retrieves and validates only the header, uses the Sheets read-only scope and never imports products. Product import still requires enabled reading. Account-specific views direct owners to all accounts before editing the workspace-wide connection.

The owner supplied Project ID `gen-lang-client-0143605989`, enabled Sheets API and shared the source with `axel-sheets@gen-lang-client-0143605989.iam.gserviceaccount.com` as Viewer. On 2026-11-12 the supplied JSON was validated against that identity, moved from the project root into ignored `storage/secrets/google-service-account.json`, and imported through the settings validation handler. The application stores the credential encrypted in PostgreSQL; the original JSON file remains in ignored local storage and is not part of Docker build context. A filename exclusion was added to `.gitignore` as additional protection for downloads placed in the root.

Live header read succeeded while periodic reading was paused. Backup job 561 completed before enabling the connection and importing. The verified snapshot at `2026-11-12T09:15:03.368Z` contains 1,490 rows: US 1,264; UK 158; other origins 68. One row has an unknown cost, and three duplicate account/SKU rows follow the existing first-row costing rule. The source mode is `service-account`, credentials are configured and automatic reading is enabled. Scheduled reads run with the full synchronization cycle; this is not a Google push subscription.

Validation: existing web suite passed; three additional DOM scenarios cover draft preservation, paused testing, upload recovery and workspace scope. Two isolated API tests cover safe save responses, key retention, metadata validation, disconnect, read-only header testing and blocked paused imports. Docker build passed. Live Google authentication, header validation, import and persisted status were verified; API, web and PostgreSQL remained healthy. Visual browser review remains pending separately.

Configured Google reads run within the full synchronization cycle; manual refresh is also available. The source page explicitly distinguishes snapshots from enabled automatic reading. Costs on existing orders remain frozen before product replacement. Unknown accounts, changed critical headers, empty snapshots and unexpectedly large row-count reductions reject replacement.

Operator snapshot import: `node tools/migration/import-sheet-snapshot.cjs` reads JSON from stdin (`sheetId`, `tab`, optional `gid`, `at`, `workspaceId`, and `values` including the header). Run inside the API runtime after backup. Local snapshot files belong under ignored `storage/snapshots`; never commit business data or connector credentials.
