// Compares the program's numbers with the values cached in the Google Sheets export.
// Usage: node tools/verify.js <unzipped "New Amazon.xlsx"> <unzipped "Amazon Dashboard.xlsx">
const { openBook, readSheet } = require('./xlsx');
const store = require('../db');
const logic = require('../logic');

const [opsDir, dashDir] = process.argv.slice(2);
const ops = openBook(opsDir), dash = openBook(dashDir);
const d = store.derived();
const f = x => typeof x === 'number' ? x.toFixed(2) : String(x);
const near = (a, b) => Math.abs((+a || 0) - (+b || 0)) < 0.01;

const sheet = readSheet(dash, 'Dashboard');
const from = logic.parseDate(sheet[0][1]), to = logic.parseDate(sheet[0][3]);
console.log(`Dashboard ${from} .. ${to}`);
const mine = new Map(logic.dashboard(d, from, to).map(r => [r.metric, r]));
let bad = 0;
for (const row of sheet.slice(3)) {
  const m = mine.get(String(row[0] || '').trim());
  if (!m) continue;
  const pairs = [['total', 1], ['axel', 2], ['novena', 3]];
  const diff = pairs.filter(([k, i]) => row[i] !== undefined && !near(m[k], row[i]));
  if (diff.length) bad++;
  console.log(`${diff.length ? 'DIFF' : ' ok '} ${m.metric.padEnd(30)} sheet ${pairs.map(([, i]) => f(row[i] ?? 0)).join(' / ')}${diff.length ? '   app ' + pairs.map(([k]) => f(m[k])).join(' / ') : ''}`);
}

const inv = readSheet(ops, 'Inventory').slice(1).filter(r => r[2]);
let invBad = 0;
const COLS = { start: 4, cost: 5, price: 6, sent: 8, received: 9, problem: 10, transit: 11, stock: 12, sold: 15, sellableReturns: 16, unsellableReturns: 17, reimbursedReturns: 18, lossReturns: 19, reimbursedLost: 20 };
inv.forEach((r, i) => {
  const m = d.inventory[i];
  if (!m || m.sku !== String(r[2]).trim()) { invBad++; return; }
  const diff = Object.entries(COLS).filter(([k, c]) => !near(m[k], r[c]));
  if (diff.length || (r[7] || '') !== m.account) { if (invBad++ < 8) console.log('  inventory diff', m.sku, diff.map(([k, c]) => `${k}: sheet ${r[c]} app ${m[k]}`).join(', '), (r[7] || '') !== m.account ? `account: sheet ${r[7]} app ${m.account}` : ''); }
});
console.log(`Inventory rows: sheet ${inv.length}, app ${d.inventory.length}, rows that differ: ${invBad}`);

const total = (rows, c) => rows.reduce((a, r) => a + (typeof r[c] === 'number' ? r[c] : 0), 0);
const cmp = (label, a, b) => console.log(`${near(a, b) ? ' ok ' : 'DIFF'} ${label.padEnd(34)} sheet ${f(a)}   app ${f(b)}`);
const exp = readSheet(ops, 'Expenses').slice(1).filter(r => r[0]);
cmp('Expenses rows', exp.length, d.expenses.length);
cmp('Expenses amount', total(exp, 7), d.expenses.reduce((a, e) => a + e.amount, 0));
for (const cat of [...new Set(d.expenses.map(e => e.category))]) cmp('  ' + cat, total(exp.filter(r => String(r[5]).trim() === cat), 7), d.expenses.filter(e => e.category === cat).reduce((a, e) => a + e.amount, 0));
const ri = readSheet(ops, 'Returns Impact').slice(2).filter(r => r[2]);
cmp('Returns rows', ri.length, d.returns.length);
cmp('Return sales deduction', total(ri, 11), d.returns.reduce((a, r) => a + r.salesDeduction, 0));
cmp('Returned cost', total(ri, 13), d.returns.reduce((a, r) => a + r.returnedCost, 0));
cmp('Loss amount', total(ri, 19), d.returns.reduce((a, r) => a + r.loss, 0));
const ord = readSheet(ops, 'Orders Report').slice(2).filter(r => r[0]);
cmp('Order rows', ord.length, d.orders.length);
cmp('Orders total cost', total(ord, 33), d.orders.reduce((a, o) => a + o.totalCost, 0));
console.log(bad || invBad ? '\nSome numbers differ - see DIFF lines.' : '\nAll dashboard and inventory numbers match the sheet.');
