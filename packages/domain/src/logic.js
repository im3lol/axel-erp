// Business logic ported 1:1 from the Google Sheets formulas.
// Each block names the sheet tab / column it replaces so the two can be compared.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const integrity=require('./financial-integrity');
const {classifyOrder,isSale}=require('./order-sales');
const {createCostReference}=require('./cost-reference');
const {linkReturns,linkRemovals}=require('./lifecycle');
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
  if (/WAREHOUSE_DAMAGED|CARRIER_DAMAGED/.test(disposition)) return 'Amazon Claim';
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
  if (/fba inventory fee|fba transaction fees/.test(tt)) return 'FBA Inventory Fee';
  if (fba !== 0) return 'FBA Fees';
  if (selling !== 0) return 'Selling Fees';
  if (otherFee !== 0) return 'Other Transaction Fees';
  if (other !== 0) return 'Other Fees';
  return 'Amazon Fees';
}
const AMAZON_FEE_CATEGORIES = new Set(['Selling Fees', 'FBA Fees', 'Other Transaction Fees', 'FBA Inventory Fee', 'Shipping Services', 'Removal / Return Fee', 'Other Fees', 'Amazon Fees', 'Expected Amazon Fees']);

function buildAccount(s, today = new Date().toISOString().slice(0, 10)) {
  // ---------- Inventory (base columns A:H) ----------
  const master = s.products;
  const costReference=createCostReference(master,['fbastock','listing','orders','returns','reimbursements','ledger','shipments','removals'].flatMap(kind=>s[kind]||[]),s.costPolicies||[],s.sharedProducts||[]);
  const stockAsins=new Map();for(const r of s.fbastock||[]){const sku=T(r.sku),asin=T(r.asin);if(!sku||!asin)continue;if(!stockAsins.has(sku))stockAsins.set(sku,new Set());stockAsins.get(sku).add(asin);}
  const mSku = firstBy(master, 'sku'), mFnsku = firstBy(master, 'fnsku'), mAsin = firstBy(master, 'asin'), mAsinCount = countBy(master, 'asin');
  const inv = master.filter(p => T(p.sku) !== '').map(p => {
    const sku = T(p.sku), fnsku = T(p.fnsku), asin = stockAsins.get(sku)?.size===1?[...stockAsins.get(sku)][0]:T(p.asin);
    let start = V(mSku.get(sku).quantity);
    if (!isFinite(start)) start = V((mFnsku.get(fnsku) || {}).quantity);
    if (!isFinite(start)) start = asin && mAsinCount.get(asin) === 1 ? N(mAsin.get(asin).quantity) : 0;
    const m = mSku.get(sku);
    return { id: p.id, fnsku, asin, sku, name: T(p.name), start,...costReference(sku,asin,fnsku),price: N(m.price), account: T(m.account), link: T(p.link), country: T(p.country), image: T(p.image_link) };
  });
  const iSku = firstBy(inv, 'sku'), iFnsku = firstBy(inv, 'fnsku'), iAsin = firstBy(inv, 'asin'), iAsinCount = countBy(inv, 'asin');
  const uniqueAsin = asin => asin !== '' && iAsinCount.get(asin) === 1 ? iAsin.get(asin) : null;
  const bySkuThenAsin = (sku, asin) => ({...(iSku.get(sku)||uniqueAsin(asin)||{}),...costReference(sku,asin)});
  const bySkuFnskuAsin = (sku, fnsku, asin) => ({...(iSku.get(sku)||iFnsku.get(fnsku)||uniqueAsin(asin)||{}),...costReference(sku,asin,fnsku)});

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
    const costProduct=bySkuFnskuAsin(sku,T(r.fnsku),asin),costKnown=!!costProduct&&costProduct.costKnown!==false;
    const unitCost = N((costProduct || {}).cost);              // N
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
    return { id: r.id, account: T(r.account), costKnown,costReason:costProduct.costReason,identifierBasis:costProduct.identifierBasis,sku, title: T(r.title) || (iSku.get(sku) || {}).name || '', asin:costProduct.asin||asin, fnsku: T(r.fnsku), shipped, received: rec, problem: prob, transit: inTransit, unitCost, total: shipped * unitCost,
      po: T(r.po), date, rawDate: r.date, status: api ? T(r.status) : '', check, missing: check === 'MISSING' ? shipped - rec : 0, lossValue: check === 'MISSING' ? (shipped - rec) * unitCost : 0, source: api ? 'Amazon' : 'Manual' };
  });

  // ---------- Orders Report (AE:AI) ----------
  const orders = [];
  const lineBySku = new Map(), lineByAsin = new Map(), sold = new Map();
  for (const o of s.orders) {
    const orderId = T(o['amazon-order-id']);
    if (orderId.toLowerCase() === 'amazon-order-id') continue;
    const sku = T(o.sku), asin = T(o.asin);
    const p = bySkuFnskuAsin(sku,T(o.fnsku),asin);
    const qty = N(o.quantity), itemPrice = N(o['item-price']);
    const classification=classifyOrder(o),{status,cancelled}=classification;
    // the cost frozen when the order came in wins over the product's current cost (store.orderCosts)
    const candidate = s.orderCosts && s.orderCosts.get(o.ukey);
    const frozen = Number.isFinite(candidate)&&candidate>0?candidate:undefined;
    const unitCost = frozen !== undefined ? frozen : (p ? p.cost : 0);                // AG
    const row = {
      id: o.id, ukey: o.ukey, costFrozen: frozen !== undefined, productFound: frozen !== undefined || !!p && p.costKnown !== false,costReason:frozen!==undefined?'':p.costReason,costMatchBasis:p.costBasis,identifierBasis:p.identifierBasis,orderId, merchantOrderId:T(o['merchant-order-id']), date: parseDate(o['purchase-date']), ...classification, sku, asin:p.asin||asin,fnsku:T(o.fnsku),name: T(o['product-name']),
      qty, itemPrice, ...require('./order-pricing').pricing(o,classification),salesKnown:Number.isFinite(V(o['item-price'])),quantityKnown:Number.isFinite(V(o.quantity))&&V(o.quantity)>=0,currency: T(o.currency), city: T(o['ship-city']), state: T(o['ship-state']),
      account: sku === '' && asin === '' ? '' : (p ? p.account : 'NOT FOUND'),      // AF
      unitCost, totalCost: qty * unitCost,                                           // AH
    };
    orders.push(row);
    if (isSale(row) && !lineBySku.has(orderId + '|' + sku)) lineBySku.set(orderId + '|' + sku, row);
    if (isSale(row) && !lineByAsin.has(orderId + '|' + row.asin)) lineByAsin.set(orderId + '|' + row.asin, row);
    // only orders Amazon shipped (FBA) leave Amazon's warehouse; seller-shipped (Merchant / Easy Ship) orders do not
    if (classification.shipped && T(o['fulfillment-channel']).toLowerCase() !== 'merchant') add(sold, sku, qty);                                             // Inventory!P
  }

  // ---------- Reimbursements Report (S:U) + Reimbursement Impact + Reimbursements Analysis ----------
  const reimbursements = [];
  for (const r of s.reimbursements) {
    const approval = T(r['approval-date']);
    if (approval === '' || approval.toLowerCase() === 'approval-date') continue;
    const sku = T(r.sku), fnsku = T(r.fnsku), asin = T(r.asin), reason = T(r.reason), orderId = T(r['amazon-order-id']);
    const p = bySkuFnskuAsin(sku, fnsku, asin);
    const amount = N(r['amount-total']);
    const total = V(r['quantity-reimbursed-total']);
    const qty = isFinite(total) ? total : N(r['quantity-reimbursed-cash']) + N(r['quantity-reimbursed-inventory']);
    const cashQty=Number.isFinite(V(r['quantity-reimbursed-cash']))?N(r['quantity-reimbursed-cash']):Math.max(0,qty-N(r['quantity-reimbursed-inventory']));
    const candidateR = s.orderCosts && s.orderCosts.get('reimb|' + r.ukey);
    const frozenR = Number.isFinite(candidateR)&&candidateR>0?candidateR:undefined;
    const cost = frozenR !== undefined ? frozenR : (p ? p.cost : 0);
    reimbursements.push({
      id: r.id, ukey: r.ukey, costFrozen: frozenR !== undefined, productFound: frozenR !== undefined || !!p && p.costKnown !== false,costReason:frozenR!==undefined?'':p.costReason,identifierBasis:p.identifierBasis,date: parseDate(approval), reimbursementId: T(r['reimbursement-id']), caseId: T(r['case-id']), orderId, reason, sku, fnsku, asin:p.asin||asin,
      name: T(r['product-name']), originalReimbursementId:T(r['original-reimbursement-id']),amount, amountKnown:Number.isFinite(V(r['amount-total'])),quantityKnown:Number.isFinite(total)||(Number.isFinite(V(r['quantity-reimbursed-cash']))&&Number.isFinite(V(r['quantity-reimbursed-inventory']))),qty,cashQty,inventoryQty:N(r['quantity-reimbursed-inventory']),cost, productCost: cashQty * cost, profit: amount - cashQty * cost,
      account: sku === '' && fnsku === '' && asin === '' ? '' : (p ? p.account : 'NOT FOUND'),
      impact: /lost|damaged|warehouse|inbound/.test(reason.toLowerCase()),            // Reimbursement Impact filter
    });
  }

  // ---------- Returns Impact + Returns Analysis + Claims Tracker + Losses ----------
  const ordersById=new Map();for(const o of orders){if(!ordersById.has(o.orderId))ordersById.set(o.orderId,[]);ordersById.get(o.orderId).push(o);}
  const returns = [];
  const sellableRet = new Map(), unsellableRet = new Map(), reimbursedRet = new Map(), lossRet = new Map();
  for (const r of s.returns) {
    const orderId = T(r['order-id']);
    if (orderId === '' || orderId.toLowerCase() === 'order-id') continue;
    const sku = T(r.sku), asin = T(r.asin), disposition = T(r['detailed-disposition']), reason = T(r.reason);
    const qty = N(r.quantity);
    const sellable = disposition.toUpperCase() === 'SELLABLE';
    const p = bySkuFnskuAsin(sku,T(r.fnsku),asin);
    const matches=(ordersById.get(orderId)||[]).filter(o=>isSale(o)&&(p.asin?o.asin===p.asin:sku&&o.sku===sku));
    const sameCost=matches.length&&matches.every(o=>o.productFound&&o.unitCost===matches[0].unitCost);
    const matchedQty=matches.reduce((n,o)=>n+o.qty,0);
    const matched=matches.length?{...matches[0],qty:matchedQty,itemPrice:matches.reduce((n,o)=>n+o.itemPrice,0),productFound:!!sameCost,salesKnown:matches.every(o=>o.salesKnown),quantityKnown:matches.every(o=>o.quantityKnown)}:null;
    const lineS=matched,lineA=null;
    const account = lineS ? lineS.account : lineA ? lineA.account : (p ? p.account : 'NOT FOUND');          // J
    const unitSale = lineS && lineS.qty ? lineS.itemPrice / lineS.qty : lineA && lineA.qty ? lineA.itemPrice / lineA.qty : 0; // K
    const sold = lineS || lineA;
    const unitCost = sold && sold.productFound ? sold.unitCost : (p ? p.cost : 0);       // M
    const returnedCost = qty * unitCost;                                             // N
    const reimb = 0; // Event linkage is resolved once, after all returns are known.
    const category = returnCategory(disposition, reason);
    const row = {
      id: r.id, ukey: r.ukey, costKnown:!!(sold?.productFound||p&&p.costKnown!==false),costReason:sold?.productFound?'':p.costReason,identifierBasis:p.identifierBasis,claimCostKnown:!!(sold?.productFound||p.costKnown),date: parseDate(r['return-date']), orderId, sku, asin:p.asin||asin, fnsku: T(r.fnsku), name: T(r['product-name']), qty, disposition, reason,
      comments: T(r['customer-comments']), account, unitSale, salesKnown:!!sold&&sold.salesKnown!==false&&sold.quantityKnown!==false&&sold.qty>0,salesDeduction: qty * unitSale, unitCost, returnedCost, sellable,
      stockAction: sellable ? 'Return To Stock' : 'Do Not Return To Stock',
      reimbursement: reimb, reimbStatus: sellable ? 'No Claim Needed' : reimb > 0 ? 'Reimbursed' : 'No Reimbursement',
      reimbSale: sellable ? 0 : Math.max(reimb, 0), loss: sellable || reimb > 0 ? 0 : returnedCost,          // S, T
      category,
      claim: !!p.asin && category === 'Amazon Claim' && !sellable,
      claimCost: unitCost, claimReimbursed:0,orderLinked:!!matched,originalOrderQty:matchedQty,orderLinkStatus:matched?'الطلب + ASIN داخل الحساب':'الطلب الأصلي غير موجود',
    };
    row.claimStatus = row.claimReimbursed > 0 ? 'Reimbursed' : 'Need Claim';
    returns.push(row);
  }
  linkReturns(returns,reimbursements);
  // A return whose order Amazon replaced (a free replacement order points back to it) was not refunded: it is marked
  // with the replacement order and kept out of customer refunds and sales deductions.
  const replacementsOf = new Map();
  for (const o of orders) if (o.replacementOf) { if (!replacementsOf.has(o.replacementOf)) replacementsOf.set(o.replacementOf, new Set()); replacementsOf.get(o.replacementOf).add(o.orderId); }
  for (const r of returns) { const reps = replacementsOf.get(r.orderId); r.replaced = !!reps; r.replacementOrderId = reps ? [...reps].join('، ') : ''; r.replacementStatus = reps ? 'اتبعت بديل للعميل (استبدال، مفيش استرداد)' : ''; }
  for(const r of returns){
    if(r.sellable)add(sellableRet,r.sku,r.qty);
    else{add(unsellableRet,r.sku,r.qty);add(reimbursedRet,r.sku,r.reimbursedQty);}
    if(!r.sellable)add(lossRet,r.sku,Math.max(0,r.qty-r.reimbursedQty));
  }
  const losses = returns.filter(r => r.loss > 0 || !r.sellable && r.qty>r.reimbursedQty && r.costKnown===false).map(r=>({...r,returnQty:r.qty,qty:Math.max(0,r.qty-r.reimbursedQty)}));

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
  const zero = { fulfillable: 0, transfer: 0, processing: 0, unfulfillable: 0, researching: 0, inbound: 0, pendingOrders: 0,
    customerDamaged: 0, warehouseDamaged: 0, distributorDamaged: 0, carrierDamaged: 0, defective: 0, expired: 0, inboundWorking: 0, inboundShipped: 0, inboundReceiving: 0 };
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
    // Unfulfillable and inbound in Amazon's own terms; the unclassified rest keeps older snapshots consistent.
    i.amzCustomerDamaged = x.customerDamaged; i.amzWarehouseDamaged = x.warehouseDamaged; i.amzDistributorDamaged = x.distributorDamaged;
    i.amzCarrierDamaged = x.carrierDamaged; i.amzDefective = x.defective; i.amzExpired = x.expired;
    i.amzInboundWorking = x.inboundWorking; i.amzInboundShipped = x.inboundShipped; i.amzInboundReceiving = x.inboundReceiving;
    i.availableValue = x.fulfillable * i.cost; i.unsellableValue = x.unfulfillable * i.cost; i.reservedValue = (x.transfer + x.processing) * i.cost;
    i.researchingValue = x.researching * i.cost; i.inboundValue = x.inbound * i.cost;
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
  // Finances API rows (source 'finances') stand for settlements not imported yet; they replace a hand-uploaded
  // line for the same order + SKU the same way a settlement does.
  const apiLines = new Set(s.transactions.filter(t => t.source === 'finances' && T(t['order id']) !== '').map(t => lineKey(t)));
  for (const t of s.transactions) {
    if (t.source !== 'settlement') continue;
    if (T(t['order id']) !== '' && /^(order|refund)$/i.test(T(t.type))) settledLines.add(lineKey(t));
    if (t['settlement start'] && t['settlement end']) periods.set(t['settlement start'] + t['settlement end'], [Date.parse(t['settlement start']), Date.parse(t['settlement end'])]);
  }
  const superseded = t => {
    if (t.source === 'settlement') return false;
    // A released Finances API line that names its settlement reaches here only when that settlement is not imported
    // (see unsettledEntries): it is new money, e.g. a later shipment of an order whose first shipment a settlement
    // already has. Only deferred lines (and lines without a settlement id) give way to a settlement line of the same
    // order + SKU.
    if (t.source === 'finances' && T(t['transaction status']).toLowerCase() !== 'deferred' && T(t['settlement id']) !== '') return false;
    if (settledLines.has(lineKey(t))) return true;
    if (t.source !== 'finances' && apiLines.has(lineKey(t))) return true;
    if (t.source === 'finances') return false;
    if (/^(order|refund)$/i.test(T(t.type)) && T(t['order id']) !== '') return false;
    if (T(t['transaction status']).toLowerCase() === 'deferred') return false;     // not paid out yet: no settlement has it
    const ms = when(t);
    for (const [a, b] of periods.values()) if (ms >= a && ms < b) return true;
    return false;
  };

  const expenses = [];
  const refundTx = [];
  // Pick & Pack / shipping / COD parts of an order line's "fba fees". Finances API rows carry them; an older
  // settlement line takes them from the Finances API record of the same line (s.fbaDetail), when the totals agree.
  const feeKey = t => T(t.account) + '|' + T(t.type).toLowerCase() + '|' + T(t['order id']) + '|' + T(t.sku);
  const settledFba = new Map();
  for (const t of s.transactions) if (t.source === 'settlement' && /^(order|refund)$/i.test(T(t.type))) settledFba.set(feeKey(t), (settledFba.get(feeKey(t)) || 0) + N(t['fba fees']));
  const fbaSplit = (t, fba) => {
    if (!fba || !/^(order|refund)$/i.test(T(t.type))) return null;
    if (['fba pick pack', 'fba shipping', 'fba cod'].some(k => T(t[k]) !== '')) return { pick: N(t['fba pick pack']), ship: N(t['fba shipping']), cod: N(t['fba cod']) };
    const d = s.fbaDetail && s.fbaDetail.get(feeKey(t)), total = settledFba.get(feeKey(t));
    if (!d || !total || Math.abs(d.fba - total) >= 1 || !d.fba) return null;
    const share = fba / d.fba;
    return { pick: d.pick * share, ship: d.ship * share, cod: d.cod * share };
  };
  // Every effective money line, dated the way Amazon's payments (Date Range) report dates it: at the time Amazon first
  // recorded it, not when a settlement released it. Lines still deferred are marked; Amazon's report lists them only
  // once released.
  const payments = [];
  const amazonTime = t => { if (t._amazonAt) return t._amazonAt; const posted = /^(order|refund)$/i.test(T(t.type)) && T(t['order id']) && s.fbaDetail ? s.fbaDetail.get(feeKey(t))?.posted : null; if (posted) return posted; const ms = when(t); return Number.isFinite(ms) ? new Date(ms).toISOString() : ''; };
  for (const t of s.transactions) {
    if (superseded(t)) continue;
    {
      // The same fee split and category as the expense lines, so the overview can add Amazon-dated lines the same way.
      const at = amazonTime(t), sel = N(t['selling fees']), fb = N(t['fba fees']), of = N(t['other transaction fees']), ot = N(t.other);
      const cat = expenseCategory(T(t.type), T(t.description), sel, fb, of, ot), reimbursement = /adjustment/i.test(T(t.type)) && /reimbursement/i.test(T(t.description)), sp = fbaSplit(t, fb);
      const fees = cat === 'EXCLUDE - Transfer' || reimbursement ? null : { commission: -sel, fba: -fb, pickPack: sp ? -sp.pick : null, shipping: sp ? -sp.ship : null, cod: sp ? -sp.cod : null, otherFee: -of, other: -ot };
      payments.push({ t, amazonAt: at, amazonDate: cairoDate(at), released: T(t['transaction status']).toLowerCase() !== 'deferred', category: cat, fees, cost: fees ? -(sel + fb + of + ot) : 0 });
    }
    const selling = N(t['selling fees']), fba = N(t['fba fees']), otherFee = N(t['other transaction fees']), other = N(t.other);
    const type = T(t.type), desc = T(t.description), sku = T(t.sku);
    // `date` (the sale date for an order line) still dates the refund deduction below. The expense line itself is dated
    // the day Amazon recorded it, in Cairo time, as Amazon's payments report does (owner decision 2026-12-16).
    const sale = (t.source === 'settlement' || t.source === 'finances') && type.toLowerCase() === 'order' && lineBySku.get(T(t['order id']) + '|' + sku);
    const date = (sale && sale.date) || parseDate(t['date/time']);
    if (!date) continue;
    if (type.toLowerCase() === 'refund' && N(t['product sales']) !== 0) {
      const orderId = T(t['order id']),product=costReference(sku,T(t.asin),T(t.fnsku));
      const line = product.asin?lineByAsin.get(orderId+'|'+product.asin):lineBySku.get(orderId+'|'+sku);
      // a refund for an order that is not in the Orders data (sold before the data starts) is listed but not deducted,
      // because its sale was never counted in Gross Sales either
      refundTx.push({ id: t.id, date, orderId, sku,asin:product.asin||line?.asin||'',name: desc, qty: N(t.quantity), amount: -N(t['product sales']), source: 'Refund transaction', counted: !!line,
        account: line ? line.account : iSku.has(sku) ? iSku.get(sku).account : 'NOT FOUND', reimbursed:null });
    }
    const category = expenseCategory(type, desc, selling, fba, otherFee, other);
    if (category === 'EXCLUDE - Transfer') continue;
    const tt = type.toLowerCase(), dd = desc.toLowerCase();
    const amount = /adjustment/.test(tt) && /reimbursement/.test(dd) ? 0 : -(selling + fba + otherFee + other);
    if (amount === 0) continue;
    const account = sku !== '' ? (iSku.has(sku) ? iSku.get(sku).account : 'NOT FOUND') : 'Shared';
    // Each fee type as a cost (positive), so a report can show commission and Pick & Pack apart; amount stays the total.
    const split = fbaSplit(t, fba);
    const fees = /adjustment/.test(tt) && /reimbursement/.test(dd) ? null : { commission: -selling, fba: -fba, pickPack: split ? -split.pick : null, shipping: split ? -split.ship : null, cod: split ? -split.cod : null, otherFee: -otherFee, other: -other };
    expenses.push({ id: t.id, date: cairoDate(amazonTime(t)) || date, saleDate: date, account, type, status: T(t['transaction status']), category, description: desc, amount, orderId: T(t['order id']), sku, fees });
  }

  // ---------- Sales deductions ----------
  // Changed from the sheet (which used the Returns Report only): the money actually refunded comes from the Refund rows
  // of the Transaction Report, so refunds with no physical return are counted too. A return whose refund row has not been
  // uploaded yet (or never appears, e.g. a refused delivery) still falls back to the Returns Impact value.
  const refundKey=r=>r.orderId+'|'+(r.asin?'asin:'+r.asin:'sku:'+r.sku);
  const refundedLines = new Set(refundTx.map(refundKey));
  const returnedLines = new Set(returns.map(refundKey));
  for (const r of refundTx) r.status = !r.counted ? 'Order not in data - not counted' : returnedLines.has(refundKey(r)) ? 'Returned' : 'No return received';
  // A return with no refund anywhere is an estimate only while a refund can still arrive. Once Finances API has read
  // 30 days past the return and found nothing, the customer was not refunded: no deduction, listed for follow-up.
  const cover = s.financeCoverage, plusDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const refundWindowClosed = r => !!cover && !!r.date && r.date >= cover.from.slice(0, 10) && plusDays(r.date, 30) <= cover.through.slice(0, 10) && plusDays(r.date, 30) <= today;
  const refunds = refundTx.concat(returns.filter(r => !r.replaced && (r.salesDeduction !== 0 || !r.salesKnown) && !refundedLines.has(refundKey(r)))
    .map(r => {
      const counted = !!(lineBySku.get(r.orderId+'|'+r.sku)||lineByAsin.get(r.orderId+'|'+r.asin));
      if (refundWindowClosed(r)) return { id: r.id, date: r.date, orderId: r.orderId, sku: r.sku, asin: r.asin, name: r.name, qty: r.qty, amount: 0, amountKnown: true, estimatedAmount: r.salesDeduction, source: 'No refund issued', counted, account: r.account, status: 'مرتجع بدون استرداد', reimbursed: r.reimbursement };
      return { id: r.id, date: r.date, orderId: r.orderId, sku: r.sku, name: r.name, qty: r.qty, amount: r.salesDeduction,amountKnown:r.salesKnown,source: 'Returns report', counted, account: r.account, status: 'Returned', reimbursed: r.reimbursement };
    }));
  const deductions = refunds.filter(r => r.counted);

  const removals = s.removals.filter(r => T(r['order-id']).toLowerCase() !== 'order-id').map(r => {
    const p=bySkuFnskuAsin(T(r.sku),T(r.fnsku),T(r.asin));
    return {
    id: r.id, account:T(r.account),asin:p.asin,costKnown:p.costKnown,costReason:p.costReason,identifierBasis:p.identifierBasis,unitCost:p.cost,shippedValue:N(r['shipped-quantity'])*p.cost,disposedValue:N(r['disposed-quantity'])*p.cost,date: parseDate(r['request-date']), orderId: T(r['order-id']), type: T(r['order-type']), status: T(r['order-status']), sku: T(r.sku), fnsku: T(r.fnsku),
    disposition: T(r.disposition), requested: N(r['requested-quantity']), cancelled: N(r['cancelled-quantity']), disposed: N(r['disposed-quantity']),
    shipped: N(r['shipped-quantity']), inProcess: N(r['in-process-quantity']), fee: N(r['removal-fee']), name: (iSku.get(T(r.sku)) || {}).name || '',
  };});

  // ---------- Inventory Ledger: every movement Amazon records (received, sold, returned, damaged, lost, found, moved, removed)
  const EVENT_AR = { Shipments: 'بيع (اتشحن لعميل)', CustomerReturns: 'مرتجع من عميل', Receipts: 'استلام من شحنة', VendorReturns: 'سحب من أمازون (Removal)', WhseTransfers: 'نقل بين مخازن أمازون', Adjustments: 'تسوية (تلف / فقد / عثور)' };
  const REASON_AR = { M: 'اتفقد في المخزن', F: 'اتلقى بعد ما كان مفقود', E: 'اتلف في مخزن أمازون', D: 'اتعدم', O: 'تصحيح جرد' };
  const ledgerDate = parseLedgerDate;
  const ledger = (s.ledger || []).map(r => {
    const sku = T(r.msku), fnsku = T(r.fnsku), asin = T(r.asin), p = bySkuFnskuAsin(sku, fnsku, asin), event = T(r['event type']), reason = T(r.reason);
    return { id: r.id, date: ledgerDate(r), account: p ? p.account : 'NOT FOUND', sku, fnsku, asin:p.asin||asin, name: T(r.title) || (p ? p.name : ''), event, eventAr: EVENT_AR[event] || event,
      qty: N(r.quantity), fc: T(r['fulfillment center']), disposition: T(r.disposition), reason, reasonAr: REASON_AR[reason] || '', reference: T(r['reference id']), country: T(r.country) };
  });
  linkRemovals(removals,ledger);
  require('./order-removals').linkOrderRemovals(orders,removals);
  const disposals=require('./lifecycle').classifyDisposals(removals,returns);
  const claims=require('./claims');
  claims.allocateInbound(shipments,reimbursements);
  const warehouseClaims=claims.warehouseClaims(ledger,reimbursements,inv);
  expenses.push(...expectedOrderFees(orders,expenses,s.financeCoverage));

  return { costPolicies:s.costPolicies||[],financeReconcile:s.financeReconcile||[],ledger, amazonOnly, inventory: inv, shipments, orders, reimbursements, returns, losses, disposals, warehouseClaims, expenses, refunds, deductions, removals, payments };
}

// Calculate each seller independently: identical SKUs/ASINs must never join across accounts.
function build(s, today = new Date().toISOString().slice(0,10)) {
  const kinds=['products','shipments','manual','orders','returns','transactions','reimbursements','removals','fbastock','listing','ledger','costPolicies','financeReconcile'];
  const source=Object.fromEntries(kinds.map(k=>[k,s[k] || []]));
  const ownership=new Map();
  for(const p of source.products) { const sku=T(p.sku); if(!ownership.has(sku))ownership.set(sku,new Set()); if(p.account)ownership.get(sku).add(T(p.account)); }
  const accountOf=row=>T(row.account) || (ownership.get(T(row.sku || row.msku))?.size===1 ? [...ownership.get(T(row.sku || row.msku))][0] : 'Unclassified');
  const accounts=new Set(kinds.flatMap(k=>source[k].map(accountOf)));
  if(!accounts.size)accounts.add('Unclassified');
  const result={};
  for(const account of accounts) {
    const part=Object.fromEntries(kinds.map(k=>[k,source[k].filter(r=>accountOf(r)===account).map(r=>({...r,account:account==='Unclassified' ? (r.account || '') : account}))]));
    part.orderCosts=s.orderCosts;part.fbaDetail=s.fbaDetail;
    part.financeCoverage=(s.financeCoverage||{})[account]||null;
    // Cost-sheet rows of the workspace's other sellers (see cost-reference "shared"). A single-seller build gets them
    // from s.workspaceProducts, since its own product list holds only that seller.
    part.sharedProducts=(s.workspaceProducts?.list||source.products).filter(p=>T(p.account)&&T(p.account)!==account&&p.source!=='amazon');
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
    // What Finances API has fully read per account: tells "payment on its way" from "payment missing".
    // Not enumerable: callers that walk every record list of the result never meet it.
    if(part.financeCoverage){if(!result.financeCoverage)Object.defineProperty(result,'financeCoverage',{value:{},enumerable:false});result.financeCoverage[account]=part.financeCoverage;}
    for(const m of part.manual) result.expenses.push({id:m.id,date:parseDate(m.date),account:m.account || 'Shared',type:'Manual',category:'Manual',description:T(m.description),amount:N(m.amount)});
  }
  return result;
}

// Amazon's payments report selects a period by the seller's local (Cairo) days and prints the times in UTC.
const cairoDays = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const cairoDate = iso => { const ms = Date.parse(iso); return Number.isFinite(ms) ? cairoDays.format(new Date(ms)) : String(iso || '').slice(0, 10); };

// ---------- Amazon fees of sold orders Amazon has not posted yet ----------
// The owner closes a period on what each order will bring in (sale − Amazon fees − cost), not on what has been paid out.
// An order whose fees Amazon has not posted yet carries the fees per unit of the same SKU's latest posted orders, or
// the seller's fee share of sales when the SKU has none. Amazon's real fees replace them as soon as they are posted.
// Only orders in Amazon's still-open financial cycle (from 3 days before what Finances API has fully read): older
// orders without fees are a data gap to fix, never filled with an estimate.
const FEE_SAMPLE = 10, OPEN_CYCLE_DAYS = 3;
function expectedOrderFees(orders, expenses, coverage) {
  if (!coverage || !coverage.through) return [];
  const openFrom = new Date(Date.parse(coverage.through) - OPEN_CYCLE_DAYS * 86400000).toISOString().slice(0, 10);
  const posted = new Map();
  for (const e of expenses) if (/^order$/i.test(T(e.type)) && e.orderId) posted.set(e.orderId + '|' + e.sku, (posted.get(e.orderId + '|' + e.sku) || 0) + e.amount);
  const sold = orders.filter(o => isSale(o) && o.qty > 0 && o.itemPrice > 0).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const perSku = new Map(); let fees = 0, sales = 0;
  for (const o of sold) {
    const f = posted.get(o.orderId + '|' + o.sku); if (f === undefined || f <= 0) continue;
    fees += f; sales += o.itemPrice;
    const x = perSku.get(o.sku) || { fees: 0, qty: 0, n: 0 }; if (x.n < FEE_SAMPLE) { x.fees += f; x.qty += o.qty; x.n++; } perSku.set(o.sku, x);
  }
  const share = sales > 0 ? fees / sales : null, out = [];
  for (const o of sold) {
    if (posted.has(o.orderId + '|' + o.sku) || !(o.date >= openFrom)) continue;
    const x = perSku.get(o.sku), amount = x && x.qty ? x.fees / x.qty * o.qty : share !== null ? o.itemPrice * share : null;
    if (amount === null) continue;
    out.push({ id: 'expected-fees:' + o.id, date: o.date, account: o.account, type: 'Order', status: 'متوقعة', category: 'Expected Amazon Fees', source: 'estimate',
      basis: x && x.qty ? 'متوسط رسوم آخر ' + x.n + ' طلبات لنفس SKU' : 'نسبة رسوم أمازون من المبيعات', description: 'رسوم أمازون المتوقعة (لم تُسجّل بعد)', amount: Math.round(amount * 100) / 100, orderId: o.orderId, sku: o.sku });
  }
  return out;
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
  const live = isSale;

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
  // Units disposed from stock were never sold, so unlike return losses their cost is not inside product cost.
  const disposalLoss = sum(d.disposals || [], r => r.loss || 0);
  const totalExpenses = plus(amazonFees, ads, storage, subscription, lossCost, disposalLoss, manual);
  const netProfit = minus(grossProfit, totalExpenses);
  // for the tax return: everything Amazon takes out of the sales (its fees, ads, storage, subscription)
  const amazonCharges = plus(amazonFees, ads, storage, subscription);

  const stock = fn => sum(d.inventory, fn, { ranged: false });
  const rows = [
    ['Gross Sales', grossSales], ['Return Sales Deduction', returnDeduction], ['Reimbursement Sales', reimbSales], ['Net Sales', netSales],
    ['Orders Product Cost', ordersCost], ['Reimbursement Product Cost', reimbCost], ['Sellable Returned Cost', sellableCost], ['Loss Returned Cost', lossCost],
    ['Net Product Cost', netCost], ['Gross Profit Before Expenses', grossProfit],
    ['Amazon Fees', amazonFees], ['Ads', ads], ['Storage Fees', storage], ['Subscription', subscription], ['Losses', lossCost], ['Disposal Losses', disposalLoss],
    ['Manual Expenses', manual], ['Total Expenses', totalExpenses], ['Net Profit', netProfit],
    ['Amazon Charges', amazonCharges], ['Net Sales After Amazon Charges', minus(netSales, amazonCharges)],
    ['Units Sold', sum(d.orders, o => o.qty, { where: live })], ['Returned Qty', sum(d.returns, r => r.qty)], ['Loss Qty', sum(d.losses, r => r.qty)],
    ['Current Stock Qty', stock(i => i.stock)], ['Current Stock Cost Value', stock(i => i.stock * i.cost)], ['Expected Stock Sales Value', stock(i => i.stock * i.price)],
    ['Shipment Sent Qty', sum(d.shipments, x => x.shipped)], ['Shipment Sent Cost', sum(d.shipments, x => x.shipped * x.unitCost)],
  ];
  const gaps=[null,'Axel','Novena'].map(account=>integrity.missingInputs(d,from,to,account));
  return rows.map(([metric,v])=>{
    const row={metric,total:v[0],axel:v[1],novena:v[2],unclassified:v[0]-v[1]-v[2]};
    for(const [i,column]of ['total','axel','novena'].entries())if(!integrity.complete(metric,gaps[i]))row[column]=null;
    if(row.total===null||row.axel===null||row.novena===null)row.unclassified=null;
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
  const live = isSale;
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
  const gaps=[null,'Axel','Novena'].map(account=>integrity.missingInputs(d,from,to,account));
  return rows.map(([metric,v])=>{
    const row={metric,total:v[0],axel:v[1],novena:v[2],unclassified:v[0]-v[1]-v[2]};
    for(const [i,column]of ['total','axel','novena'].entries())if(!integrity.complete(metric,gaps[i]))row[column]=null;
    if(row.total===null||row.axel===null||row.novena===null)row.unclassified=null;
    return row;
  });
}

// ---------- Net sales per calendar month (for the dashboard chart) ----------
// Months start where the order data is complete (a month with orders on at least 20 days, and every month after it),
// so a few stray old orders do not draw a misleading tiny bar.
function monthly(d, account, today = new Date().toISOString().slice(0, 10)) {
  const netRow = (from, to) => dashboard(d, from, to).find(x => x.metric === 'Net Sales');
  const pick = r => account === 'Axel' ? r.axel : account === 'Novena' ? r.novena : r.total;
  // Each month split by account (null = that part is not complete), for the account switch on the overview chart.
  const split = r => ({ total: r.total, Axel: r.axel, Novena: r.novena });
  const days = new Map();
  for (const o of d.orders) if (isSale(o) && o.date) { const m = o.date.slice(0, 7); if (!days.has(m)) days.set(m, new Set()); days.get(m).add(o.date); }
  const thisMonth = today.slice(0, 7);
  const months = [];
  for (let k = 11; k >= 0; k--) { const t = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1)); months.push(t.toISOString().slice(0, 7)); }
  let start = 0;
  months.forEach((m, i) => { if (m !== thisMonth && (days.get(m) || new Set()).size < 20) start = i + 1; });
  const lastDay = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).toISOString().slice(0, 10);
  const out = months.slice(start).map(m => { const r = netRow(m + '-01', m === thisMonth ? today : lastDay(m)); return { month: m, net: pick(r), byAccount: split(r), partial: m === thisMonth }; });
  // this month so far against the same days of last month (a fair comparison while the month is still running)
  const prev = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const prevTo = prev + '-' + String(Math.min(+today.slice(8, 10), +lastDay(prev).slice(8, 10))).padStart(2, '0');
  const now = netRow(thisMonth + '-01', today), before = netRow(prev + '-01', prevTo);
  // the last complete month against the month before it
  const full = out.filter(x => !x.partial), last = full[full.length - 1] || null, prior = full[full.length - 2] || null;
  return {
    months: out,
    soFar: { from: thisMonth + '-01', to: today, net: pick(now), byAccount: split(now), prevFrom: prev + '-01', prevTo, prevNet: pick(before), prevByAccount: split(before) },
    lastFull: last ? { month: last.month, net: last.net, byAccount: last.byAccount, prevMonth: prior ? prior.month : null, prevNet: prior ? prior.net : null, prevByAccount: prior ? prior.byAccount : null } : null
  };
}

module.exports = { monthly, goods, build, dashboard, parseDate, parseLedgerDate, T, N, V, expectedOrderFees };
