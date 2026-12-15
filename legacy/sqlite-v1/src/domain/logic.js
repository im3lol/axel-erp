// Business logic ported 1:1 from the Google Sheets formulas.
// Each block names the sheet tab / column it replaces so the two can be compared.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => (y > 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? `${y}-${pad(m)}-${pad(d)}` : null;
const serial = n => { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); };

// "Clean Date" columns: ISO timestamps, d-m-yyyy, "31 May 2026 9:33:23 PM UTC", or a sheet date serial.
function parseDate(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return serial(v);
  const t = String(v).trim();
  let m;
  if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(t))) return iso(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(t))) return iso(+m[3], +m[2], +m[1]);
  const mon = /[A-Za-z]{3,}/.exec(t), yr = /\d{4}/.exec(t);
  if (mon && yr) {
    const mi = MONTHS.indexOf(mon[0].slice(0, 3).toLowerCase());
    const day = /^(\d{1,2})\b/.exec(t) || /[A-Za-z]+\.?\s+(\d{1,2})\b/.exec(t);
    if (mi >= 0 && day) return iso(+yr[0], mi + 1, +day[1]);
  }
  if (/^\d{5}(\.\d+)?$/.test(t)) return serial(+t);
  return null;
}

const T = v => v == null ? '' : String(v).trim();
// Amazon Ledger's plain Date column uses month/day/year; prefer its ISO timestamp when present.
function parseLedgerDate(row) {
  const value=T(row['date and time']) || T(row.date);
  const m=/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  return m ? iso(+m[3],+m[1],+m[2]) : parseDate(value);
}
// VALUE(): number or NaN
const V = v => {
  if (typeof v === 'number') return v;
  if (v == null) return NaN;
  const t = String(v).replace(/,/g, '').trim();
  return t === '' ? NaN : +t;
};
// IFERROR(VALUE(x),0)
const N = v => { const n = V(v); return isFinite(n) ? n : 0; };

const firstBy = (rows, key) => { const m = new Map(); for (const r of rows) { const k = T(r[key]); if (k !== '' && !m.has(k)) m.set(k, r); } return m; };
const countBy = (rows, key) => { const m = new Map(); for (const r of rows) { const k = T(r[key]); if (k !== '') m.set(k, (m.get(k) || 0) + 1); } return m; };
const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);

// Returns Analysis!J
function returnCategory(disposition, reason) {
  if (/DAMAGED_BY_FC|DAMAGED_BY_CARRIER|SWITCHEROO/.test(reason)) return 'Amazon Claim';
  if (/CUSTOMER_DAMAGED/.test(disposition)) return 'Amazon Claim';
  if (/QUALITY_UNACCEPTABLE|DEFECTIVE|NOT_AS_DESCRIBED|MISSING_PARTS/.test(reason)) return 'Quality Issue';
  if (/UNWANTED_ITEM|FOUND_BETTER_PRICE|MISORDERED|ORDERED_WRONG_ITEM|APPAREL_STYLE|NOT_COMPATIBLE|UNAUTHORIZED_PURCHASE|MISSED_ESTIMATED_DELIVERY/.test(reason)) return 'Customer Preference';
  if (/UNDELIVERABLE_UNKNOWN|UNDELIVERABLE_REFUSED/.test(reason)) return 'Delivery Problem';
  return 'Review';
}

// Expenses!A2 -> category
function expenseCategory(type, desc, selling, fba, otherFee, other) {
  const tt = T(type).toLowerCase();
  // Changed from the sheet: on Order/Refund rows the description is the product name ("...Pads", "Brush Heads"),
  // so the keyword rules below must not read it.
  const dd = tt === 'order' || tt === 'refund' ? '' : T(desc).toLowerCase();
  if (/transfer/.test(tt)) return 'EXCLUDE - Transfer';
  if (/advertising|ads|sponsored|campaign/.test(dd)) return 'Ads';
  if (/subscription/.test(dd)) return 'Subscription';
  if (/long-term storage|storage fee|fba storage/.test(dd)) return 'Storage Fees';
  if (/removal|return fee/.test(dd)) return 'Removal / Return Fee';
  if (/shipping services/.test(tt) || /easy ship|weight handling/.test(dd)) return 'Shipping Services';
  if (/fba inventory fee/.test(tt)) return 'FBA Inventory Fee';
  if (fba !== 0) return 'FBA Fees';
  if (selling !== 0) return 'Selling Fees';
  if (otherFee !== 0) return 'Other Transaction Fees';
  if (other !== 0) return 'Other Fees';
  return 'Amazon Fees';
}
const AMAZON_FEE_CATEGORIES = new Set(['Selling Fees', 'FBA Fees', 'Other Transaction Fees', 'FBA Inventory Fee', 'Shipping Services', 'Removal / Return Fee', 'Other Fees', 'Amazon Fees']);

function buildAccount(s, today = new Date().toISOString().slice(0, 10)) {
  // ---------- Inventory (base columns A:H) ----------
  const master = s.products;
  const mSku = firstBy(master, 'sku'), mFnsku = firstBy(master, 'fnsku'), mAsin = firstBy(master, 'asin'), mAsinCount = countBy(master, 'asin');
  const inv = master.filter(p => T(p.sku) !== '').map(p => {
    const sku = T(p.sku), fnsku = T(p.fnsku), asin = T(p.asin);
    let start = V(mSku.get(sku).quantity);
    if (!isFinite(start)) start = V((mFnsku.get(fnsku) || {}).quantity);
    if (!isFinite(start)) start = asin && mAsinCount.get(asin) === 1 ? N(mAsin.get(asin).quantity) : 0;
    const m = mSku.get(sku);
    return { id: p.id, fnsku, asin, sku, name: T(p.name), start, cost: N(m.cost), price: N(m.price), account: T(m.account), link: T(p.link), country: T(p.country), image: T(p.image_link), costKnown: p.costKnown !== false && Number.isFinite(V(m.cost)) };
  });
  const iSku = firstBy(inv, 'sku'), iFnsku = firstBy(inv, 'fnsku'), iAsin = firstBy(inv, 'asin'), iAsinCount = countBy(inv, 'asin');
  const uniqueAsin = asin => asin !== '' && iAsinCount.get(asin) === 1 ? iAsin.get(asin) : null;
  const bySkuThenAsin = (sku, asin) => iSku.get(sku) || uniqueAsin(asin);
  const bySkuFnskuAsin = (sku, fnsku, asin) => iSku.get(sku) || iFnsku.get(fnsku) || uniqueAsin(asin);

  // ---------- Shipments (from Amazon, or typed in by hand) ----------
  const maxShipDate = serial((Date.parse(today) - Date.UTC(1899, 11, 30)) / 86400000 + 30);
  const sent = new Map(), received = new Map(), problem = new Map(), transit = new Map();
  // A shipment line pulled from Amazon (source 'api') replaces a hand-entered line for the same shipment ID + SKU.
  // the day Amazon first received anything of each shipment (Inventory Ledger, "Receipts"), used when no usable date is stored
  const firstReceipt = new Map();
  for (const l of s.ledger || []) {
    if (T(l['event type']) !== 'Receipts') continue;
    const ref = T(l['reference id']), d = parseLedgerDate(l);
    if (ref && d && (!firstReceipt.has(ref) || d < firstReceipt.get(ref))) firstReceipt.set(ref, d);
  }
  const fromAmazon = new Set(s.shipments.filter(r => r.source === 'api').map(r => T(r.po) + '|' + T(r.sku)));
  const dead = r => r.source === 'api' && /^(CANCELLED|DELETED)$/i.test(T(r.status));   // never left the warehouse
  const shipments = s.shipments.filter(r => !dead(r) && (r.source === 'api' || !fromAmazon.has(T(r.po) + '|' + T(r.sku)))).map(r => {
    const api = r.source === 'api';
    const sku = T(r.sku), asin = T(r.asin) || (api ? T((iSku.get(sku) || {}).asin) : '');
    const shipped = N(r.shipped), rec = N(r.received);
    const closed = api && /^CLOSED$/i.test(T(r.status));
    // for Amazon lines: once Amazon closes the shipment, whatever was not received is a problem, not "in transit"
    const prob = api ? (closed ? Math.max(shipped - rec, 0) : 0) : N(r.problem);
    const inTransit = api ? (closed ? 0 : Math.max(shipped - rec, 0)) : (asin === '' ? 0 : shipped - rec - prob);   // M
    const unitCost = N((iSku.get(sku) || uniqueAsin(asin) || {}).cost);              // N
    // A shipment from Amazon carries its creation date in its name, "... (28/09/2025 13:21) ..." (day/month on Amazon.eg,
    // month/day only when the first number cannot be a month). That date is the one used.
    const nm = api && /\((\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(T(r.name));
    const named = nm ? (+nm[2] > 12 ? iso(+nm[3], +nm[1], +nm[2]) : iso(+nm[3], +nm[2], +nm[1])) : null;
    let date = named || parseDate(r.date);                                           // R
    // A date in the future is a day and month read the wrong way round (11/03 taken as 3 November): turn it back,
    // and if that still is not a real past date, use the day Amazon received the shipment.
    if (date && date > today) { const [y, m, dd] = date.split('-'); const back = iso(+y, +dd, +m); date = back && back <= today ? back : null; }
    if (!date) date = firstReceipt.get(T(r.po)) || null;
    add(sent, sku, shipped); add(received, sku, rec); add(problem, sku, prob); add(transit, sku, inTransit);
    const check = rec === shipped ? 'Matched' : rec > shipped ? 'Received more' : closed ? 'MISSING' : api ? 'Receiving' : (prob > 0 ? 'MISSING' : 'Receiving');
    return { id: r.id, account: T(r.account), sku, title: T(r.title) || (iSku.get(sku) || {}).name || '', asin, fnsku: T(r.fnsku), shipped, received: rec, problem: prob, transit: inTransit, unitCost, total: shipped * unitCost,
      po: T(r.po), date, rawDate: r.date, status: api ? T(r.status) : '', check, missing: check === 'MISSING' ? shipped - rec : 0, lossValue: check === 'MISSING' ? (shipped - rec) * unitCost : 0, source: api ? 'Amazon' : 'Manual' };
  });

  // ---------- Orders Report (AE:AI) ----------
  const orders = [];
  const lineBySku = new Map(), lineByAsin = new Map(), sold = new Map();
  for (const o of s.orders) {
    const orderId = T(o['amazon-order-id']);
    if (orderId.toLowerCase() === 'amazon-order-id') continue;
    const sku = T(o.sku), asin = T(o.asin);
    const p = bySkuThenAsin(sku, asin);
    const qty = N(o.quantity), itemPrice = N(o['item-price']);
    const status = T(o['order-status']);
    const cancelled = status.toLowerCase() === 'cancelled';
    // the cost frozen when the order came in wins over the product's current cost (store.orderCosts)
    const frozen = s.orderCosts && s.orderCosts.get(o.ukey);
    const unitCost = frozen !== undefined ? frozen : (p ? p.cost : 0);                // AG
    const row = {
      id: o.id, ukey: o.ukey, costFrozen: frozen !== undefined, productFound: !!p && p.costKnown !== false, orderId, date: parseDate(o['purchase-date']), status, cancelled, sku, asin, name: T(o['product-name']),
      qty, itemPrice, currency: T(o.currency), city: T(o['ship-city']), state: T(o['ship-state']),
      account: sku === '' && asin === '' ? '' : (p ? p.account : 'NOT FOUND'),      // AF
      unitCost, totalCost: qty * unitCost,                                           // AH
    };
    orders.push(row);
    if (!lineBySku.has(orderId + '|' + sku)) lineBySku.set(orderId + '|' + sku, row);
    if (!lineByAsin.has(orderId + '|' + asin)) lineByAsin.set(orderId + '|' + asin, row);
    // only orders Amazon shipped (FBA) leave Amazon's warehouse; seller-shipped (Merchant / Easy Ship) orders do not
    if (!cancelled && T(o['fulfillment-channel']).toLowerCase() !== 'merchant') add(sold, sku, qty);                                             // Inventory!P
  }

  // ---------- Reimbursements Report (S:U) + Reimbursement Impact + Reimbursements Analysis ----------
  const reimbursements = [];
  const reimbByOrderAsin = new Map(), reimbByAsin = new Map(), reimbByOrder = new Map();
  for (const r of s.reimbursements) {
    const approval = T(r['approval-date']);
    if (approval === '' || approval.toLowerCase() === 'approval-date') continue;
    const sku = T(r.sku), fnsku = T(r.fnsku), asin = T(r.asin), reason = T(r.reason), orderId = T(r['amazon-order-id']);
    const p = bySkuFnskuAsin(sku, fnsku, asin);
    const amount = N(r['amount-total']);
    const total = V(r['quantity-reimbursed-total']);
    const qty = isFinite(total) ? total : N(r['quantity-reimbursed-cash']) + N(r['quantity-reimbursed-inventory']);
    const frozenR = s.orderCosts && s.orderCosts.get('reimb|' + r.ukey);   // cost of the lost units when Amazon paid for them
    const cost = frozenR !== undefined ? frozenR : (p ? p.cost : 0);
    reimbursements.push({
      id: r.id, ukey: r.ukey, costFrozen: frozenR !== undefined, productFound: !!p, date: parseDate(approval), reimbursementId: T(r['reimbursement-id']), caseId: T(r['case-id']), orderId, reason, sku, fnsku, asin,
      name: T(r['product-name']), amount, qty, cost, productCost: qty * cost, profit: amount - N(r['quantity-reimbursed-cash']) * cost,
      account: sku === '' && fnsku === '' && asin === '' ? '' : (p ? p.account : 'NOT FOUND'),
      impact: /lost|damaged|warehouse|inbound/.test(reason.toLowerCase()),            // Reimbursement Impact filter
    });
    if (asin !== '') { add(reimbByOrderAsin, orderId + '|' + asin, amount); add(reimbByAsin, asin, amount); }
    if (orderId !== '') add(reimbByOrder, orderId, amount);
  }

  // ---------- Returns Impact + Returns Analysis + Claims Tracker + Losses ----------
  const returns = [];
  const sellableRet = new Map(), unsellableRet = new Map(), reimbursedRet = new Map(), lossRet = new Map();
  for (const r of s.returns) {
    const orderId = T(r['order-id']);
    if (orderId === '' || orderId.toLowerCase() === 'order-id') continue;
    const sku = T(r.sku), asin = T(r.asin), disposition = T(r['detailed-disposition']), reason = T(r.reason);
    const qty = N(r.quantity);
    const sellable = disposition.toUpperCase() === 'SELLABLE';
    const lineS = lineBySku.get(orderId + '|' + sku), lineA = lineByAsin.get(orderId + '|' + asin);
    const p = bySkuThenAsin(sku, asin);
    const account = lineS ? lineS.account : lineA ? lineA.account : (p ? p.account : 'NOT FOUND');          // J
    const unitSale = lineS && lineS.qty ? lineS.itemPrice / lineS.qty : lineA && lineA.qty ? lineA.itemPrice / lineA.qty : 0; // K
    const sold = lineS || lineA;
    const unitCost = sold && sold.productFound ? sold.unitCost : (p ? p.cost : 0);       // M
    const returnedCost = qty * unitCost;                                             // N
    const reimb = sellable ? 0 : (reimbByOrderAsin.get(orderId + '|' + asin) || 0);  // Q
    const category = returnCategory(disposition, reason);
    const row = {
      id: r.id, ukey: r.ukey, date: parseDate(r['return-date']), orderId, sku, asin, fnsku: T(r.fnsku), name: T(r['product-name']), qty, disposition, reason,
      comments: T(r['customer-comments']), account, unitSale, salesDeduction: qty * unitSale, unitCost, returnedCost, sellable,
      stockAction: sellable ? 'Return To Stock' : 'Do Not Return To Stock',
      reimbursement: reimb, reimbStatus: sellable ? 'No Claim Needed' : reimb > 0 ? 'Reimbursed' : 'No Reimbursement',
      reimbSale: sellable ? 0 : Math.max(reimb, 0), loss: sellable || reimb > 0 ? 0 : returnedCost,          // S, T
      category,
      claim: asin !== '' && category === 'Amazon Claim' && disposition !== 'SELLABLE',
      claimCost: N((iAsin.get(asin) || {}).cost), claimReimbursed: reimbByAsin.get(asin) || 0,
    };
    row.claimStatus = row.claimReimbursed > 0 ? 'Reimbursed' : 'Need Claim';
    returns.push(row);
    if (sellable) add(sellableRet, sku, qty);                                        // Inventory!Q
    else { add(unsellableRet, sku, qty); if (row.reimbSale > 0) add(reimbursedRet, sku, qty); }  // R, S
    if (row.loss > 0) add(lossRet, sku, qty);                                        // T
  }
  const losses = returns.filter(r => r.loss > 0);

  // ---------- Inventory (I:U) ----------
  const impact = reimbursements.filter(r => r.impact);
  for (const i of inv) {
    i.sent = sent.get(i.sku) || 0; i.received = received.get(i.sku) || 0; i.problem = problem.get(i.sku) || 0; i.transit = transit.get(i.sku) || 0;
    i.sold = sold.get(i.sku) || 0;
    i.sellableReturns = sellableRet.get(i.sku) || 0; i.unsellableReturns = unsellableRet.get(i.sku) || 0;
    i.reimbursedReturns = reimbursedRet.get(i.sku) || 0; i.lossReturns = lossRet.get(i.sku) || 0;
    const asinOk = i.asin !== '' && iAsinCount.get(i.asin) === 1;
    i.reimbursedLost = 0;                                                            // U
    for (const r of impact) if (r.sku === i.sku || (i.fnsku !== '' && r.fnsku === i.fnsku) || (asinOk && r.asin === i.asin)) i.reimbursedLost += r.qty;
    i.stock = i.start + i.received - i.sold + i.sellableReturns - i.reimbursedLost;  // M
  }

  // ---------- What Amazon itself reports (stock per SKU, listing price) ----------
  // The stock is Amazon's own count. (The sheet-era formula above is no longer shown or used for the stock.)
  // Owned stock = sellable + moving between warehouses + being processed + unsellable + under investigation.
  // Units reserved for customer orders are left out: those orders are already counted as sold.
  const zero = { fulfillable: 0, transfer: 0, processing: 0, unfulfillable: 0, researching: 0, inbound: 0, pendingOrders: 0 };
  const amazonStock = new Map(), stockAccounts = new Set(), stockAccountOf = new Map();
  for (const r of s.fbastock || []) {
    stockAccounts.add(T(r.account)); stockAccountOf.set(T(r.sku), T(r.account));
    const k = T(r.sku), x = amazonStock.get(k) || { ...zero };
    for (const f of Object.keys(zero)) x[f] += N(r[f]);
    amazonStock.set(k, x);
  }
  const listPrice = new Map();
  for (const r of s.listing || []) { const p = N(r.price); if (p > 0 && !listPrice.has(T(r.sku))) listPrice.set(T(r.sku), p); }
  const seenSku = new Set();
  for (const i of inv) {
    i.calcStock = i.stock;
    i.sheetPrice = i.price;
    if (listPrice.has(i.sku)) i.price = listPrice.get(i.sku);                       // the price the product is listed at on Amazon
    const first = !seenSku.has(i.sku); seenSku.add(i.sku);
    i.duplicate = first ? '' : 'مكرر';                                              // a SKU written twice in the sheet: count it once
    // the stock is what Amazon reports, nothing else (zero until the account has been pulled from Amazon)
    const x = first && stockAccounts.has(i.account) ? (amazonStock.get(i.sku) || zero) : zero;
    i.amzAvailable = x.fulfillable; i.amzReserved = x.transfer + x.processing; i.amzUnfulfillable = x.unfulfillable;
    i.amzResearching = x.researching; i.amzInbound = x.inbound; i.amzPendingOrders = x.pendingOrders;
    i.stock = x.fulfillable + x.transfer + x.processing + x.unfulfillable + x.researching;
    i.stockValue = i.stock * i.cost;
  }
  const known = new Set(inv.map(i => i.sku));
  const amazonOnly = [...amazonStock].filter(([k, x]) => !known.has(k) && (x.fulfillable + x.unfulfillable + x.transfer + x.processing + x.researching) > 0).map(([k, x]) => ({ sku: k, account: stockAccountOf.get(k), qty: x.fulfillable + x.unfulfillable + x.transfer + x.processing + x.researching }));

  // ---------- Expenses (from Transaction Report) ----------
  // Transactions come from two sources: the Date Range report uploaded by hand, and settlement reports pulled from Amazon.
  // The same transaction can be in both (with a different date: the hand report shows a deferred order on its own date,
  // the settlement on the day the money was released), so where they overlap the settlement wins:
  //  - an Order/Refund line that a settlement also has for the same order + SKU is dropped from the hand report;
  //  - so is any other released hand-report line (ads, storage, ...) dated inside a period a settlement already covers.
  // Order/Refund lines are only ever dropped by the exact match, so one that is still waiting for its settlement stays counted.
  const lineKey = t => T(t.type).toLowerCase() + '|' + T(t['order id']) + '|' + T(t.sku);
  const when = t => { const ms = Date.parse(T(t['date/time'])); return isNaN(ms) ? Date.parse(parseDate(t['date/time']) + 'T12:00:00Z') : ms; };
  const settledLines = new Set(), periods = new Map();
  for (const t of s.transactions) {
    if (t.source !== 'settlement') continue;
    if (T(t['order id']) !== '' && /^(order|refund)$/i.test(T(t.type))) settledLines.add(lineKey(t));
    if (t['settlement start'] && t['settlement end']) periods.set(t['settlement start'] + t['settlement end'], [Date.parse(t['settlement start']), Date.parse(t['settlement end'])]);
  }
  const superseded = t => {
    if (t.source === 'settlement') return false;
    if (settledLines.has(lineKey(t))) return true;
    if (/^(order|refund)$/i.test(T(t.type)) && T(t['order id']) !== '') return false;
    if (T(t['transaction status']).toLowerCase() === 'deferred') return false;     // not paid out yet: no settlement has it
    const ms = when(t);
    for (const [a, b] of periods.values()) if (ms >= a && ms < b) return true;
    return false;
  };

  const expenses = [];
  const refundTx = [];
  for (const t of s.transactions) {
    if (superseded(t)) continue;
    const selling = N(t['selling fees']), fba = N(t['fba fees']), otherFee = N(t['other transaction fees']), other = N(t.other);
    const type = T(t.type), desc = T(t.description), sku = T(t.sku);
    // A settlement dates an order's fees on the day they were released, about a week after the sale. Keep them with the
    // sale, as the hand report does, so a period's fees belong to that period's orders.
    const sale = t.source === 'settlement' && type.toLowerCase() === 'order' && lineBySku.get(T(t['order id']) + '|' + sku);
    const date = (sale && sale.date) || parseDate(t['date/time']);
    if (!date) continue;
    if (type.toLowerCase() === 'refund' && N(t['product sales']) !== 0) {
      const orderId = T(t['order id']), line = lineBySku.get(orderId + '|' + sku);
      // a refund for an order that is not in the Orders data (sold before the data starts) is listed but not deducted,
      // because its sale was never counted in Gross Sales either
      refundTx.push({ id: t.id, date, orderId, sku, name: desc, qty: N(t.quantity), amount: -N(t['product sales']), source: 'Refund transaction', counted: !!line,
        account: line ? line.account : iSku.has(sku) ? iSku.get(sku).account : 'NOT FOUND', reimbursed: reimbByOrder.get(orderId) || 0 });
    }
    const category = expenseCategory(type, desc, selling, fba, otherFee, other);
    if (category === 'EXCLUDE - Transfer') continue;
    const tt = type.toLowerCase(), dd = desc.toLowerCase();
    const amount = /adjustment/.test(tt) && /reimbursement/.test(dd) ? 0 : -(selling + fba + otherFee + other);
    if (amount === 0) continue;
    const account = sku !== '' ? (iSku.has(sku) ? iSku.get(sku).account : 'NOT FOUND') : 'Shared';
    expenses.push({ id: t.id, date, account, type, status: T(t['transaction status']), category, description: desc, amount, orderId: T(t['order id']), sku });
  }

  // ---------- Sales deductions ----------
  // Changed from the sheet (which used the Returns Report only): the money actually refunded comes from the Refund rows
  // of the Transaction Report, so refunds with no physical return are counted too. A return whose refund row has not been
  // uploaded yet (or never appears, e.g. a refused delivery) still falls back to the Returns Impact value.
  const refundedLines = new Set(refundTx.map(r => r.orderId + '|' + r.sku));
  const returnedLines = new Set(returns.map(r => r.orderId + '|' + r.sku));
  for (const r of refundTx) r.status = !r.counted ? 'Order not in data - not counted' : returnedLines.has(r.orderId + '|' + r.sku) ? 'Returned' : 'No return received';
  const refunds = refundTx.concat(returns.filter(r => r.salesDeduction !== 0 && !refundedLines.has(r.orderId + '|' + r.sku))
    .map(r => ({ id: r.id, date: r.date, orderId: r.orderId, sku: r.sku, name: r.name, qty: r.qty, amount: r.salesDeduction, source: 'Returns report', counted: true, account: r.account, status: 'Returned', reimbursed: r.reimbursement })));
  const deductions = refunds.filter(r => r.counted);

  const removals = s.removals.filter(r => T(r['order-id']).toLowerCase() !== 'order-id').map(r => ({
    id: r.id, date: parseDate(r['request-date']), orderId: T(r['order-id']), type: T(r['order-type']), status: T(r['order-status']), sku: T(r.sku), fnsku: T(r.fnsku),
    disposition: T(r.disposition), requested: N(r['requested-quantity']), cancelled: N(r['cancelled-quantity']), disposed: N(r['disposed-quantity']),
    shipped: N(r['shipped-quantity']), inProcess: N(r['in-process-quantity']), fee: N(r['removal-fee']), name: (iSku.get(T(r.sku)) || {}).name || '',
  }));

  // ---------- Inventory Ledger: every movement Amazon records (received, sold, returned, damaged, lost, found, moved, removed)
  const EVENT_AR = { Shipments: 'بيع (اتشحن لعميل)', CustomerReturns: 'مرتجع من عميل', Receipts: 'استلام من شحنة', VendorReturns: 'سحب من أمازون (Removal)', WhseTransfers: 'نقل بين مخازن أمازون', Adjustments: 'تسوية (تلف / فقد / عثور)' };
  const REASON_AR = { M: 'اتفقد في المخزن', F: 'اتلقى بعد ما كان مفقود', E: 'اتلف في مخزن أمازون', D: 'اتعدم', O: 'تصحيح جرد' };
  const ledgerDate = parseLedgerDate;
  const ledger = (s.ledger || []).map(r => {
    const sku = T(r.msku), fnsku = T(r.fnsku), asin = T(r.asin), p = bySkuFnskuAsin(sku, fnsku, asin), event = T(r['event type']), reason = T(r.reason);
    return { id: r.id, date: ledgerDate(r), account: p ? p.account : 'NOT FOUND', sku, fnsku, asin, name: T(r.title) || (p ? p.name : ''), event, eventAr: EVENT_AR[event] || event,
      qty: N(r.quantity), fc: T(r['fulfillment center']), disposition: T(r.disposition), reason, reasonAr: REASON_AR[reason] || '', reference: T(r['reference id']), country: T(r.country) };
  });

  return { ledger, amazonOnly, inventory: inv, shipments, orders, reimbursements, returns, losses, expenses, refunds, deductions, removals };
}

// Calculate each seller independently: identical SKUs/ASINs must never join across accounts.
function build(s, today = new Date().toISOString().slice(0,10)) {
  const kinds=['products','shipments','manual','orders','returns','transactions','reimbursements','removals','fbastock','listing','ledger'];
  const source=Object.fromEntries(kinds.map(k=>[k,s[k] || []]));
  const ownership=new Map();
  for(const p of source.products) { const sku=T(p.sku); if(!ownership.has(sku))ownership.set(sku,new Set()); if(p.account)ownership.get(sku).add(T(p.account)); }
  const accountOf=row=>T(row.account) || (ownership.get(T(row.sku || row.msku))?.size===1 ? [...ownership.get(T(row.sku || row.msku))][0] : 'Unclassified');
  const accounts=new Set(kinds.flatMap(k=>source[k].map(accountOf)));
  if(!accounts.size)accounts.add('Unclassified');
  const result={};
  for(const account of accounts) {
    const part=Object.fromEntries(kinds.map(k=>[k,source[k].filter(r=>accountOf(r)===account).map(r=>({...r,account:account==='Unclassified' ? (r.account || '') : account}))]));
    part.orderCosts=s.orderCosts;
    const known=new Set(part.products.map(p=>T(p.sku)));
    for(const row of [...part.fbastock,...part.listing,...part.orders,...part.returns,...part.reimbursements,...part.ledger]) {
      const sku=T(row.sku || row.msku);
      if(!sku || known.has(sku))continue;
      known.add(sku);
      part.products.push({id:'amazon:'+account+':'+sku,sku,asin:T(row.asin),fnsku:T(row.fnsku),name:T(row.name || row['product-name'] || row.title),account,costKnown:false,source:'amazon'});
    }
    const d=buildAccount(part,today);
    for(const [key,rows] of Object.entries(d)) {
      if(!result[key])result[key]=[];
      result[key].push(...rows.map(r=>({...r,...(account!=='Unclassified' && 'account' in r ? {account} : {})})));
    }
    for(const m of part.manual) result.expenses.push({id:m.id,date:parseDate(m.date),account:m.account || 'Shared',type:'Manual',category:'Manual',description:T(m.description),amount:N(m.amount)});
  }
  return result;
}

// ---------- Dashboard ----------
function dashboard(d, from, to) {
  const inR = x => x && x >= from && x <= to;
  const ACC = ['Axel', 'Novena'];
  // [total, Axel, Novena]; "Shared" rows are split 50/50 like the sheet when shared=true
  const sum = (rows, val, { dateKey = 'date', where = () => true, shared = false, ranged = true } = {}) => {
    const out = [0, 0, 0];
    for (const r of rows) {
      if ((ranged && !inR(r[dateKey])) || !where(r)) continue;
      const v = val(r);
      out[0] += v;
      const i = ACC.indexOf(r.account);
      if (i >= 0) out[i + 1] += v;
      else if (shared && r.account === 'Shared') { out[1] += v / 2; out[2] += v / 2; }
    }
    return out;
  };
  const ops = (a, b, f) => a.map((x, i) => f(x, b[i]));
  const plus = (...xs) => xs.reduce((a, b) => ops(a, b, (x, y) => x + y));
  const minus = (a, b) => ops(a, b, (x, y) => x - y);
  const live = o => !o.cancelled;

  const grossSales = sum(d.orders, o => o.itemPrice, { where: live });
  const returnDeduction = sum(d.deductions, r => r.amount);
  const reimbSales = sum(d.reimbursements, r => r.amount);
  const netSales = plus(minus(grossSales, returnDeduction), reimbSales);
  const ordersCost = sum(d.orders, o => o.totalCost, { where: live });
  const reimbCost = sum(d.reimbursements, r => r.productCost, { where: r => r.impact });
  const sellableCost = sum(d.returns, r => r.returnedCost, { where: r => r.sellable });
  const lossCost = sum(d.losses, r => r.loss);
  const netCost = minus(minus(plus(ordersCost, reimbCost), sellableCost), lossCost);
  const grossProfit = minus(netSales, netCost);
  const exp = test => sum(d.expenses, e => e.amount, { where: e => test(e.category), shared: true });
  const amazonFees = exp(c => AMAZON_FEE_CATEGORIES.has(c));
  const ads = exp(c => c === 'Ads'), storage = exp(c => c === 'Storage Fees'), subscription = exp(c => c === 'Subscription');
  const manual = exp(c => c === 'Manual');
  const totalExpenses = plus(amazonFees, ads, storage, subscription, lossCost, manual);
  const netProfit = minus(grossProfit, totalExpenses);
  // for the tax return: everything Amazon takes out of the sales (its fees, ads, storage, subscription)
  const amazonCharges = plus(amazonFees, ads, storage, subscription);

  const stock = fn => sum(d.inventory, fn, { ranged: false });
  const rows = [
    ['Gross Sales', grossSales], ['Return Sales Deduction', returnDeduction], ['Reimbursement Sales', reimbSales], ['Net Sales', netSales],
    ['Orders Product Cost', ordersCost], ['Reimbursement Product Cost', reimbCost], ['Sellable Returned Cost', sellableCost], ['Loss Returned Cost', lossCost],
    ['Net Product Cost', netCost], ['Gross Profit Before Expenses', grossProfit],
    ['Amazon Fees', amazonFees], ['Ads', ads], ['Storage Fees', storage], ['Subscription', subscription], ['Losses', lossCost],
    ['Manual Expenses', manual], ['Total Expenses', totalExpenses], ['Net Profit', netProfit],
    ['Amazon Charges', amazonCharges], ['Net Sales After Amazon Charges', minus(netSales, amazonCharges)],
    ['Units Sold', sum(d.orders, o => o.qty, { where: live })], ['Returned Qty', sum(d.returns, r => r.qty)], ['Loss Qty', sum(d.losses, r => r.qty)],
    ['Current Stock Qty', stock(i => i.stock)], ['Current Stock Cost Value', stock(i => i.stock * i.cost)], ['Expected Stock Sales Value', stock(i => i.stock * i.price)],
    ['Shipment Sent Qty', sum(d.shipments, x => x.shipped)], ['Shipment Sent Cost', sum(d.shipments, x => x.shipped * x.unitCost)],
  ];
  const costMetrics=new Set(['Orders Product Cost','Reimbursement Product Cost','Sellable Returned Cost','Loss Returned Cost','Net Product Cost','Gross Profit Before Expenses','Losses','Total Expenses','Net Profit']);
  const missingCost=account=>d.orders.some(o=>(!account||o.account===account)&&!o.cancelled&&inR(o.date)&&!o.productFound);
  return rows.map(([metric,v])=>{
    const row={metric,total:v[0],axel:v[1],novena:v[2],unclassified:v[0]-v[1]-v[2]};
    if(costMetrics.has(metric))for(const [column,account] of [['total',null],['axel','Axel'],['novena','Novena']])if(missingCost(account))row[column]=null;
    if(metric==='Current Stock Cost Value')for(const [column,account] of [['total',null],['axel','Axel'],['novena','Novena']])if(d.inventory.some(i=>(!account||i.account===account)&&i.stock>0&&!i.costKnown))row[column]=null;
    return row;
  });
}

// ---------- Goods dashboard: units and their cost, per account, for a period (and the stock as Amazon reports it now) ----------
function goods(d, from, to) {
  const inR = x => x && x >= from && x <= to;
  const ACC = ['Axel', 'Novena'];
  const sum = (rows, val, where = () => true, ranged = true) => {
    const out = [0, 0, 0];
    for (const r of rows) {
      if ((ranged && !inR(r.date)) || !where(r)) continue;
      const v = val(r); out[0] += v;
      const i = ACC.indexOf(r.account); if (i >= 0) out[i + 1] += v;
    }
    return out;
  };
  const live = o => !o.cancelled;
  const ev = (name, sign) => sum(d.ledger, l => Math.abs(l.qty), l => l.event === name && (!sign || Math.sign(l.qty) === sign));
  const rows = [
    // what was sold, at the cost it had when it was sold
    ['Units Sold', sum(d.orders, o => o.qty, live)], ['Cost of Units Sold', sum(d.orders, o => o.totalCost, live)],
    ['Units Returned', sum(d.returns, r => r.qty)], ['Sellable Units Returned', sum(d.returns, r => r.qty, r => r.sellable)], ['Cost of Sellable Returns', sum(d.returns, r => r.returnedCost, r => r.sellable)],
    // what was sent to Amazon
    ['Units Sent to Amazon', sum(d.shipments, x => x.shipped)], ['Cost of Units Sent', sum(d.shipments, x => x.shipped * x.unitCost)],
    ['Units Received by Amazon', sum(d.shipments, x => x.received)], ['Units Missing from Shipments', sum(d.shipments, x => x.missing || 0)], ['Value Missing from Shipments', sum(d.shipments, x => x.lossValue || 0)],
    // every movement Amazon recorded in its warehouses (Inventory Ledger)
    ['Ledger Received', ev('Receipts')], ['Ledger Shipped to Customers', ev('Shipments')], ['Ledger Customer Returns', ev('CustomerReturns')],
    ['Ledger Damaged or Lost', ev('Adjustments', -1)], ['Ledger Found', ev('Adjustments', 1)], ['Ledger Removed', ev('VendorReturns')],
    // the stock now, as Amazon reports it (not tied to the period)
    ['Stock Now', sum(d.inventory, i => i.stock, () => true, false)], ['Stock Cost Value', sum(d.inventory, i => i.stock * i.cost, () => true, false)],
    ['Stock Sales Value', sum(d.inventory, i => i.stock * i.price, () => true, false)], ['Unsellable Units Now', sum(d.inventory, i => i.amzUnfulfillable || 0, () => true, false)],
    ['Units on the Way to Amazon', sum(d.inventory, i => i.amzInbound || 0, () => true, false)],
  ];
  return rows.map(([metric, v]) => ({ metric, total: v[0], axel: v[1], novena: v[2], unclassified: v[0] - v[1] - v[2] }));
}

// ---------- Net sales per calendar month (for the dashboard chart) ----------
// Months start where the order data is complete (a month with orders on at least 20 days, and every month after it),
// so a few stray old orders do not draw a misleading tiny bar.
function monthly(d, account, today = new Date().toISOString().slice(0, 10)) {
  const pick = rows => { const r = rows.find(x => x.metric === 'Net Sales'); return account === 'Axel' ? r.axel : account === 'Novena' ? r.novena : r.total; };
  const days = new Map();
  for (const o of d.orders) if (o.date) { const m = o.date.slice(0, 7); if (!days.has(m)) days.set(m, new Set()); days.get(m).add(o.date); }
  const thisMonth = today.slice(0, 7);
  const months = [];
  for (let k = 11; k >= 0; k--) { const t = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1)); months.push(t.toISOString().slice(0, 7)); }
  let start = 0;
  months.forEach((m, i) => { if (m !== thisMonth && (days.get(m) || new Set()).size < 20) start = i + 1; });
  const lastDay = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
  const out = months.slice(start).map(m => ({ month: m, net: pick(dashboard(d, m + '-01', m === thisMonth ? today : lastDay(m))), partial: m === thisMonth }));
  // this month so far against the same days of last month (a fair comparison while the month is still running)
  const prev = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const prevTo = prev + '-' + String(Math.min(+today.slice(8, 10), +lastDay(prev).slice(8, 10))).padStart(2, '0');
  return { months: out, soFar: { from: thisMonth + '-01', to: today, net: pick(dashboard(d, thisMonth + '-01', today)), prevFrom: prev + '-01', prevTo, prevNet: pick(dashboard(d, prev + '-01', prevTo)) } };
}

module.exports = { monthly, goods, build, dashboard, parseDate, parseLedgerDate, T, N, V };
