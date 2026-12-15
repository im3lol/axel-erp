# Sales and expected profitability

The **تقرير المبيعات** (`#sales`) view includes Amazon orders awaiting shipment as well as shipped and partially shipped orders. A server-side predicate excludes cancelled orders, cancelled order items, and Non-Amazon channels. The predicate applies before filtering, facets, charts, pagination and CSV export. Clearing filters cannot restore excluded records. The **الطلبات** audit view still retains every imported status and removal link.

**الربحية المتوقعة** (`#forecast`) projects fulfilment of all those eligible orders, including waiting and partial quantities. Confirmed sale values remain Amazon `ITEM proceeds`; missing actual amounts stay unknown in source rows and actual reports. For waiting/partial items only, the forecast can use the retail unit price returned inside that same Orders API item multiplied by its quantity, labelled as an estimate. This reference can differ from final proceeds because of discounts or tax treatment. It never fills the actual `item-price`, never estimates a missing shipped amount, and yields to actual proceeds as soon as available. No catalog/listing request or Google Sheet selling price is used. Product costs use the existing selected/frozen cost. The projection operates on copies of derived orders: it does not change physical stock, financial transactions, source rows or frozen acquisition costs.

The forecast shows shipped and waiting-stage sales, product cost and margin **before fees**, with direct links to the corresponding sales records. Its profit calculation includes only recorded fees, expenses, refunds and reimbursements; it does not predict future Amazon fees, returns or cancellations. A separately labelled known-contribution subtotal remains visible when certification is incomplete. Missing-price/cost links retain seller and period. The existing actual **الأرباح والتكاليف** report continues to recognize shipped sales only; settlement coverage and lifecycle checks remain enforced. Unknown amounts are never treated as certified zero.

The order's `Pending` payment state is displayed as **بانتظار تأكيد الدفع**, separately from the item's `Unshipped` shipping state. Sales/order tables expose `priceStatus`, `priceReason`, `referenceUnitPrice` and `estimatedItemPrice`; the existing amount cell also shows a labelled estimate when the actual amount is absent, including for users with saved column preferences. CSV exports retain separate confirmed and estimated numeric columns. Filters include **بانتظار تأكيد الدفع** and **بسعر تقديري من Amazon**. Forecast drilldowns identify estimated sale contributions explicitly.

Both new reports require financial-report permission. Opening an order from sales and returning restores that sales table's filters, page, sort and scroll state.

## Ingestion

The existing local Orders API worker searches by last-updated window without a status restriction; pagination, rate limits and checkpoints are durable in PostgreSQL. Historical all-orders reports complement that incremental feed. On 2026-11-15, completed historical checkpoints for both sellers covered the configured start (2024-11-02) through 2026-11-15T00:00:00Z without gaps. This is coverage of the configured retrieval range, not a claim that Amazon supplies every historical field. The direct worker then covers recent updates including unshipped orders. No new external service is required.

Missing sale-price detail retries also cover waiting and partial eligible orders. They exclude cancelled and Non-Amazon items. An incomplete API response cannot overwrite a previously known price for an eligible waiting sale; it is staged for review/retry until resolved. Existing missing-price snapshots were queued for the same local retry, without resetting pagination or rate-limit state.

## Verification

- Domain tests cover shipped/waiting/partial projections, cancellation/channel exclusion, missing versus zero prices, missing costs, frozen costs and nonmutation of actual inventory/profit inputs.
- Isolated PostgreSQL HTTP integration covers server-side exclusions, charts, facets, CSV, seller scope, drilldown reconciliation, actionable missing-price links and financial permissions.
- JSDOM verifies return navigation for both orders and sales, and scoped forecast stage/detail links. Visual browser inspection is not part of these automated checks.
