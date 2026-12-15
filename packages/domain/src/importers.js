// Parsers for the Amazon Seller Central report files (tab- or comma-delimited text).
const { T, N } = require('./logic');

function parseDelimited(text, delim) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const has = (h, ...names) => names.every(n => h.includes(n));
function detect(header) {
  if (has(header, 'amazon-order-id', 'purchase-date')) return 'orders';
  if (has(header, 'return-date', 'detailed-disposition')) return 'returns';
  if (has(header, 'reimbursement-id', 'approval-date')) return 'reimbursements';
  if (has(header, 'request-date', 'disposed-quantity')) return 'removals';
  if (has(header, 'date/time', 'type', 'selling fees')) return 'transactions';
  if (has(header, 'settlement-id', 'amount-type', 'amount-description')) return 'settlement';
  if (has(header, 'fnsku', 'event type', 'reference id', 'quantity')) return 'ledger';   // Inventory Ledger (detailed view)
  return null;
}

// ---------- Settlement report (V2 flat file) -> the same row shape as the Date Range transaction report ----------
// The settlement file has one line per amount (Principal, Commission, ...). The Date Range report, which the sheet's
// formulas were written for, has one line per transaction with the amounts spread over columns. Column placement below
// was matched against real orders present in both: Commission -> selling fees; FBA fee, shipping chargeback and COD fee
// -> fba fees; the COD charge paid by the buyer -> other.
const stamp = v => { const m = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})/.exec(T(v)); return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}+00:00` : T(v); };
function orderColumn(amountType, description) {
  if (amountType === 'ItemPrice') return description === 'Principal' ? 'product sales' : description === 'Shipping' ? 'shipping credits' : 'other';
  if (amountType === 'Promotion') return 'promotional rebates';
  if (amountType === 'ItemFees') return /commission/i.test(description) ? 'selling fees' : 'fba fees';
  return 'other';
}
const spaced = s => s.replace(/([a-z])([A-Z])/g, '$1 $2');
function otherLine(type, amountType, description) {
  if (amountType === 'FBA Inventory Reimbursement') return { type: 'Adjustment', description: 'FBA Inventory Reimbursement - ' + description, column: 'other' };
  if (type === 'ServiceFee') return { type: 'Service Fee', description: amountType, column: 'other transaction fees' };
  if (type === 'FBAFees') return { type: 'FBA Transaction fees', description: amountType, column: 'fba fees' };   // Amazon's payments report name
  if (type === 'AmazonFees') return { type: 'Amazon Fees', description: amountType, column: 'selling fees' };
  if (type === 'other-transaction' && amountType === 'Amazon Fees') return { type: 'Service Fee', description: spaced(description), column: 'other transaction fees' };
  return { type, description: [amountType, description].filter(Boolean).join(' - '), column: 'other' };   // anything new still lands in the totals
}
function settlementToTransactions(lines) {
  const summary = lines.find(l => T(l['settlement-start-date'])) || {};
  const start = stamp(summary['settlement-start-date']), end = stamp(summary['settlement-end-date']);
  const groups = new Map();
  for (const l of lines) {
    const type = T(l['transaction-type']);
    if (!type) continue;                                             // the summary line (deposit total)
    const amountType = T(l['amount-type']), description = T(l['amount-description']), amount = N(l.amount);
    const isOrder = type === 'Order' || type === 'Refund';
    const o = isOrder ? { type, description: '', column: orderColumn(amountType, description) } : otherLine(type, amountType, description);
    const posted = stamp(l['posted-date-time']), orderId = T(l['order-id']), sku = T(l.sku);
    const key = [o.type, o.description, orderId, sku, posted, isOrder ? T(l['order-item-code']) : ''].join('|');
    let row = groups.get(key);
    if (!row) groups.set(key, row = { 'date/time': posted, 'settlement id': T(l['settlement-id']), type: o.type, 'order id': orderId, sku, description: o.description, quantity: T(l['quantity-purchased']),
      'transaction status': 'Released', source: 'settlement', 'settlement start': start, 'settlement end': end, _sum: {} });
    row._sum[o.column] = (row._sum[o.column] || 0) + amount;
    // Pick & Pack / shipping / COD parts of "fba fees", as the Finances API rows carry them.
    if (isOrder && o.column === 'fba fees') { const d = require('./finances-api').fbaDetail(description); if (d) row._sum[d] = (row._sum[d] || 0) + amount; }
    row._sum.total = (row._sum.total || 0) + amount;
  }
  return [...groups.values()].map(({ _sum, ...row }) => { for (const [k, v] of Object.entries(_sum)) row[k] = String(Math.round(v * 100) / 100); return row; });
}

// Columns the sheet added next to the raw report (recomputed by logic.js, never stored).
const DERIVED_COLUMNS = new Set(['', 'month', 'acount', 'account', 'unit cost', 'total cost', 'clean date']);

// Amazon writes the same moment with a different UTC offset from one export to the next (+02:00, +03:00, +00:00).
// Store every timestamp as +00:00 so a re-export is not seen as a change and the date part always means the UTC day.
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;
function toUtc(v) {
  if (!STAMP.test(v) || v.endsWith('+00:00')) return v;
  const d = new Date(v);
  return isNaN(d) ? v : d.toISOString().slice(0, 19) + '+00:00';
}

// table = array of arrays; finds the header row (transaction reports have a few preamble lines) and returns keyed rows.
function tableToRows(table) {
  for (let h = 0; h < Math.min(table.length, 40); h++) {
    const header = (table[h] || []).map(c => T(c).toLowerCase());
    const kind = detect(header);
    if (!kind) continue;
    const rows = [];
    for (const line of table.slice(h + 1)) {
      if (!line) continue;
      const o = {}; let any = false;
      header.forEach((name, i) => {
        if (DERIVED_COLUMNS.has(name)) return;
        let v = line[i];
        if (v == null || v === '') return;
        if (typeof v === 'number') v = String(v);
        else if (/^-?\d+\.\d+$/.test(v)) v = String(+v);   // "3750.0" and "3750" are the same value, not an update
        else v = toUtc(v);
        o[name] = v; any = true;
      });
      if (any && T(o[header[0]]).toLowerCase() !== header[0]) rows.push(o);   // skip repeated header lines
    }
    if (kind === 'settlement') return { kind: 'transactions', rows: settlementToTransactions(rows), settlement: true };
    return { kind, rows };
  }
  return null;
}

function parseReport(text) {
  text = text.replace(/^﻿/, '');
  return tableToRows(parseDelimited(text, '\t')) || tableToRows(parseDelimited(text, ','));
}

const money = v => N(v).toFixed(2);
const KEY = {
  orders: r => T(r['amazon-order-id']) + '|' + T(r.sku),
  returns: r => [r['return-date'], r['order-id'], r.sku, r['license-plate-number']].map(T).join('|'),
  reimbursements: r => [r['reimbursement-id'], r.sku, r.fnsku, r.reason].map(T).join('|'),
  removals: r => [r['order-id'], r.sku, r.fnsku, r.disposition].map(T).join('|'),
  // settlement id / status are left out on purpose: a deferred transaction gets them later and must replace itself
  // a ledger line has no id of its own; identical lines inside one file are told apart by occurrence (see db.ingest)
  ledger: r => [r['date and time'] || r.date, r.fnsku, r['event type'], r['reference id'], r['fulfillment center'], r.disposition, r.reason, r.quantity].map(T).join('|'),
  transactions: r => [T(r['date/time']), T(r.type), T(r['order id']), T(r.sku), T(r.description), money(r['product sales']), money(r['selling fees']), money(r['fba fees']), money(r['other transaction fees']), money(r.other), money(r.total)].join('|'),
};

const DATE_FIELD = { orders: 'purchase-date', returns: 'return-date', reimbursements: 'approval-date', removals: 'request-date', transactions: 'date/time', ledger: 'date and time' };
const KEEP_OLD = { orders: (old, row) => T(old['last-updated-date']) > T(row['last-updated-date']) };

module.exports = { parseReport, tableToRows, parseDelimited, KEY, KEEP_OLD, DATE_FIELD };
