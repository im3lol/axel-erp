// One-time import of the Google Sheets data.
// Usage: node tools/migrate.js <unzipped "New Amazon.xlsx"> <unzipped "Amazon Dashboard.xlsx"> [--force]
const { openBook, readSheet } = require('./xlsx');
const store = require('../db');
const { tableToRows, KEY, KEEP_OLD } = require('../importers');
const { T } = require('../logic');

const [opsDir, dashDir] = process.argv.slice(2);
const force = process.argv.includes('--force');
const existing = store.db.prepare('SELECT COUNT(*) n FROM rows').get().n;
if (existing && !force) { console.error(`Database already has ${existing} rows. Re-run with --force to replace them.`); process.exit(1); }
store.db.exec('DELETE FROM rows; DELETE FROM notes;');

const ops = openBook(opsDir), dash = openBook(dashDir);
const pick = (row, map) => { const o = {}; for (const [k, i] of Object.entries(map)) if (row[i] !== undefined) o[k] = row[i]; return o; };

const PRODUCT = { country: 0, link: 1, fnsku: 2, sku_sahal: 3, sku: 4, asin: 5, name: 6, quantity: 7, orig_price: 8, discount_amount: 9, final_foreign: 10, price_egp: 11, price_egp_tax: 12, total_tax: 13, final_carrying: 14, cost: 15, price: 16, total_shipping: 17, carrying: 18, office: 19, tax: 20, ex_rate: 21, discount: 22, image_link: 24, account: 28 };
let n = 0;
store.db.exec('BEGIN');
for (const row of readSheet(ops, 'Master 1.0').slice(1)) {
  const p = pick(row, PRODUCT);
  if (T(p.sku) || T(p.fnsku) || T(p.asin)) { store.insertRow('product', p); n++; }
}
console.log('products', n);

const SHIPMENT = { sku: 0, title: 1, asin: 2, fnsku: 3, shipped: 9, received: 10, problem: 11, po: 15, date: 16 };
for (const account of ['Axel', 'Novena']) {
  n = 0;
  for (const row of readSheet(ops, account + ' Shipments').slice(1)) {
    const s = pick(row, SHIPMENT);
    if (T(s.sku) || T(s.asin)) { store.insertRow('shipment', { account, ...s }); n++; }
  }
  console.log(account, 'shipments', n);
}

n = 0;
for (const row of readSheet(dash, 'Manual Expenses').slice(1)) {
  const m = pick(row, { date: 0, category: 1, description: 2, amount: 3, notes: 4 });
  if (m.date !== undefined && m.amount !== undefined) { store.insertRow('manual', m); n++; }
}
console.log('manual expenses', n);
store.db.exec('COMMIT');

const REPORTS = { orders: 'Orders Report', returns: 'Returns Report', transactions: 'Transaction Report', reimbursements: 'Reimbursements Report', removals: 'Removal Orders Report' };
for (const [kind, sheet] of Object.entries(REPORTS)) {
  const parsed = tableToRows(readSheet(ops, sheet));
  if (!parsed || parsed.kind !== kind) throw new Error('Unexpected layout in ' + sheet);
  console.log(kind, parsed.rows.length, 'rows ->', JSON.stringify(store.ingest(kind, parsed.rows, KEY[kind], KEEP_OLD[kind])));
}

// Manual columns: Reorder!I (ordered) and Claims Tracker!L (notes)
n = 0;
for (const row of readSheet(ops, 'Reorder').slice(1)) if (T(row[1]) && T(row[8])) { store.setNote('reorder', T(row[1]), T(row[8])); n++; }
console.log('reorder flags', n);
n = 0;
const returns = store.derived().returns;
for (const row of readSheet(ops, 'Claims Tracker').slice(1)) {
  const note = T(row[11]);
  if (!note || note === '-') continue;
  const hit = returns.find(r => r.orderId === T(row[1]) && r.asin === T(row[2]));
  if (hit) { store.setNote('claim', hit.ukey, note); n++; }
}
console.log('claim notes', n);
