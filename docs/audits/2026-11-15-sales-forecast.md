# Sales and forecast deployment — 2026-11-15

Implemented the requested inclusion of unshipped sales and their expected profit, with server-enforced cancellation / Non-Amazon exclusions. See [behavior and limitations](../sales-and-forecast.md).

Production check after deployment, 2026-11-15:

| Account | Imported order lines, all history | Eligible sales lines, all history | Excluded cancellation / Non-Amazon lines | Waiting lines in November 1–15 | Waiting lines missing Amazon amount |
| --- | ---: | ---: | ---: | ---: | ---: |
| Axel | 9,405 | 7,916 | 1,489 | 7 | 6 |
| Novena | 16,275 | 13,480 | 2,795 | 16 | 13 |

These are line counts, not unique customer orders. Amounts can change as Amazon updates the orders. Novena also has one shipped line without an Amazon sale amount. Both accounts' waiting lines have known product costs. All 19 missing-price waiting snapshots were queued for local API detail retries; the worker was observed advancing retry timestamps. An absent response amount remains unknown rather than substituted from a listing or sheet.

Historical checkpoints: 31 per account, continuous from the configured 2024-11-02 start through 2026-11-15T00:00Z. Live cursors advanced beyond 10:52Z with status `current` and no errors. No status restriction is sent to the Orders search API.

Validation: 51 domain tests, 65 web tests plus the new forecast-summary test, isolated PostgreSQL sales/forecast HTTP journey, existing report journey, direct Orders integration including waiting-price retries, and report arithmetic/quality unit tests passed. API/web images built and deployed locally; database/API/web health checks passed. PostgreSQL backup job 651 completed before deployment. Temporary test database/container/network removed. No visual browser review was performed.
