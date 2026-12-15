# Removal classification and Orders API review — 2026-11-15

## Applied to AXEL

The owner's Non-Amazon records are removal orders. The production data confirms
560 Non-Amazon order lines linked to 560 removal report lines, including 16
cancelled order lines. Matching requires the same seller, an exact Amazon or
merchant order reference, and a matching SKU or FNSKU without conflicting codes.
ASIN alone is insufficient. Multiple conflicting references remain unlinked.

Linked lines display “مسحوبات” or “مسحوبات ملغاة”. Orders have a
“المسحوبات المرتبطة” preset and an “أمر السحب المرتبط” column. Order details
link to the exact removal record IDs in the same seller/workspace. Non-Amazon
remains the original channel/financial classification for compatibility with
saved filters. Unmatched future Non-Amazon records are not assumed to be removals.

This adds navigation metadata, not transactions. Removal quantities, inventory
movements, fees, frozen product costs and revenue recognition are unchanged.
All 28 dashboard totals for 2026-11-01 through 2026-11-12 matched before/after,
including null values. Gross sales remain EGP 1,873,025.23 and units sold 798.
Net profit remains incomplete for the existing financial coverage issues.

Validation: 43 domain tests; 62 existing web tests plus the new exact removal
navigation test; isolated PostgreSQL API integration covering reports, filters,
order details and linked removal records. API/web images built and deployed,
API/web/db healthy. Browser visual inspection was not performed.

## Orders API decision

Recommend a hybrid: direct Orders API for operational order updates, with reports
retained for history, reconciliation, removals, returns and financial settlements.
This review does **not** replace or enable the production order importer.

The [current Orders API](https://developer-docs.amazon/sp-api/docs/orders-api)
is v2026-01-01. Orders older than two years are generally unavailable, so existing
historical records must be retained. This matters for AXEL's history beginning
2024-11-02.

The [migration guide](https://developer-docs.amazon/sp-api/docs/orders-api-migration-guide)
supports items in a consolidated response. Request PROCEEDS and FULFILLMENT,
with PROMOTION/CANCELLATION as needed. ITEM proceeds map to the old ItemPrice;
unitPrice is the retail display price, not a substitute for the actual line
proceeds. Preserve tax/discount/shipping breakdowns and currency; don't add totals
and their components twice. Product acquisition cost remains the selected
sheet/manual policy. API EXPENSE must not overwrite acquisition cost.

[searchOrders](https://developer-docs.amazon/sp-api/reference/searchorders)
supports updated-time windows, up to 100 orders per page and pagination. Use a
fixed upper bound at least two minutes before request time. Persist the checkpoint
only after all pages commit; use an overlap and idempotent upserts for retries.

The [rate limits](https://developer-docs.amazon/sp-api/lang-en_en/docs/orders-api-rate-limits)
are 0.0056 requests/second, burst 20 for searchOrders, and 0.5/second, burst 30
for getOrder by default. A continuously refilling search token takes about 179
seconds. Respect runtime headers/429 and coordinate requests per account across
workers. Direct API does not imply unlimited or instantaneous refresh.

[ORDER_CHANGE notifications](https://developer-docs.amazon/sp-api/lang-en_us/docs/tutorial-subscribe-to-order-change-notification)
provide event delivery through SQS. Until configured, direct Orders API still
requires incremental polling. GET/POST alone do not provide push updates.

## Read-only live probes

Using the existing encrypted credentials, both Axel and Novena returned HTTP 200
from v2026 searchOrders (one result each) and getOrder for the returned IDs.
Each sample contained one item with ITEM proceeds and SHIPPED fulfillment.
Reported usage limits were 0.0056 and 0.5 respectively. No buyer/address data was
requested; no Amazon order was changed; no probe payload was imported.

The initial getOrder probes using the latest stored report IDs returned 404 on
both accounts. Legacy v0 getOrder for other stored November 1 samples returned
200. This does not prove why those first IDs failed. Validate report/API order
IDs, aliases and source dates before enabling ingestion; never treat 404 as zero
sales or delete the existing order.

## Required implementation before switching the importer

1. Capture canonical order/item IDs, marketplace, aliases, timestamps, source and
   raw non-PII financial/fulfillment fields in a staging stream.
2. Reconcile that stream against existing report lines by seller and verified
   identifiers; prevent duplicates between API and report imports. Handle multiple
   identical SKUs per order, partial shipment/cancellation and older snapshots.
3. Compare line proceeds, tax, promotions and report totals in shadow mode for
   both sellers; missing prices stay unknown. Do not estimate from listing prices.
4. Activate incremental ingestion only after reconciliation, keeping report
   fallback and the original historical/frozen costs. Add ORDER_CHANGE triggers
   when AWS is configured.

## Subsequent implementation

The local Orders API stream was subsequently implemented and enabled at the owner's request without external event services. The review-only status above describes the earlier checkpoint. See [direct orders](../direct-orders.md) for the deployed behavior, tests and known missing-price case.
