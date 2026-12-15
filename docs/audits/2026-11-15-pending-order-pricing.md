# Pending versus Unshipped order pricing

## Evidence

Amazon's [getOrderItems reference](https://developer-docs.amazon/sp-api/reference/getorderitems) documents price suppression during `Pending` payment authorization, with prices returned after transition to `Unshipped`, `PartiallyShipped` or `Shipped`. This is the order status, not merely an item's shipping state.

The [2026 migration guide](https://developer-docs.amazon/sp-api/docs/orders-api-migration-guide#pricing) maps actual `ItemPrice` to `orderItems[].proceeds.breakdowns[].subtotal` with type `ITEM`, requested using `includedData=PROCEEDS`. It separately describes `product.price.unitPrice` as a retail display price. The existing actual-price mapping was correct; the system did not retain the separate reference price and made payment-pending items look like generic unshipped items.

Read-only live checks on 2026-11-15 sampled one missing-price Amazon order from each seller. Both current `getOrder` and legacy `getOrderItems` returned HTTP 200. Both orders were `PENDING`, their items unshipped, and both versions omitted actual item amounts. Current responses did contain EGP unit-price references (2,250 and 6,750). No customer identities/addresses were requested or logged. The initial snapshot audit also found unshipped `Non-Amazon` removal rows; these remain excluded from marketplace sales and estimates.

## Change

Store the Orders API retail reference separately in the encrypted-credential integration's existing order snapshot/row, and derive a quantity-adjusted **estimate** only for eligible waiting/partial sales. Keep actual amounts unchanged, explain payment state and price source in the UI, add precise presets, and use labelled estimates exclusively in the expected-profit projection. Actual proceeds supersede the estimate automatically; shipped missing prices, cancelled orders and removals never use it. Taxes/discounts/future fees may change the final result.

Price retries re-read existing pending order details through the local worker. Existing snapshots missing the new reference field were queued, without resetting the search cursor or rate limiter. No new external service or subscription was added.

## Verification

53 domain tests and 68 web tests passed. Isolated PostgreSQL integration verified actual-vs-estimated amounts in sales/order detail/CSV, forecast reconciliation and provenance, nonfinancial permissions, price retry persistence and the actual arithmetic regression suite. API/web builds passed; PostgreSQL backup 655 completed before deploying locally. Temporary test PostgreSQL/container/network were removed. No visual browser QA was performed.

The local worker finished re-reading all targeted old missing-reference snapshots (remaining: 0). Final live API view check: Axel had 6 waiting lines, 5 using estimates; Novena had 17 waiting lines, 14 using estimates. All 19 estimated rows still had a null actual sale amount, and each exposed a positive estimated amount separately. Waiting-stage forecast totals for November 1–15 were EGP 18,989 (Axel) and EGP 32,889.12 (Novena), including the available actual amounts plus estimates. Neither waiting stage retained a missing price or product cost. Novena still had one separate shipped line without actual proceeds; it was not estimated. Counts can change as Amazon ships or adds orders.

The frontend served the new labelled estimate renderer and `/healthz` returned `ok: true` with PostgreSQL after deployment.
