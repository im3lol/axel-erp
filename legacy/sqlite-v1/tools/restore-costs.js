// One-time: give the orders that were already in the program the product costs they had in an older backup, so a cost
// change made later in the Google Sheet does not rewrite past profit. Orders newer than the backup keep today's cost.
// Usage: node tools/restore-costs.js <backup app-YYYY-MM-DD.db>
const { DatabaseSync } = require('node:sqlite');
const store = require('../db');
const logic = require('../logic');

const file = process.argv[2];
if (!file) { console.error('Usage: node tools/restore-costs.js <backup .db file>'); process.exit(1); }
const backup = new DatabaseSync(file, { readOnly: true });
const oldProducts = backup.prepare("SELECT id, ukey, data FROM rows WHERE kind = 'product' ORDER BY id").all().map(r => ({ ...JSON.parse(r.data), id: r.id, ukey: r.ukey }));
const oldOrderKeys = new Set(backup.prepare("SELECT ukey FROM rows WHERE kind = 'orders'").all().map(r => r.ukey));
const oldReimbKeys = new Set(backup.prepare("SELECT ukey FROM rows WHERE kind = 'reimbursements'").all().map(r => r.ukey));
backup.close();

// today's data, but the product list (and so the costs) from the backup, and no frozen costs yet
const rows = { products: oldProducts, shipments: [], manual: [], orders: [], returns: [], transactions: [], reimbursements: [], removals: [], orderCosts: new Map() };
for (const r of store.db.prepare("SELECT id, kind, ukey, data FROM rows WHERE kind <> 'product' ORDER BY id").all()) {
  const o = { ...JSON.parse(r.data), id: r.id, ukey: r.ukey };
  ({ shipment: rows.shipments, manual: rows.manual })[r.kind] ? ({ shipment: rows.shipments, manual: rows.manual })[r.kind].push(o) : rows[r.kind].push(o);
}
const d = logic.build(rows);

const put = store.db.prepare("INSERT INTO notes (kind, ukey, value) VALUES ('order-cost', ?, ?) ON CONFLICT(kind, ukey) DO UPDATE SET value = excluded.value");
let restored = 0, skipped = 0;
store.db.exec('BEGIN');
for (const o of d.orders) {
  if (!oldOrderKeys.has(o.ukey) || !o.productFound) { skipped++; continue; }
  put.run(o.ukey, String(o.unitCost)); restored++;
}
for (const r of d.reimbursements) if (oldReimbKeys.has(r.ukey) && r.productFound) { put.run('reimb|' + r.ukey, String(r.cost)); restored++; }
store.db.exec('COMMIT');
store.invalidate();
const fresh = store.freezeOrderCosts();
console.log(`Old costs restored on ${restored} order and reimbursement lines; ${fresh} newer lines frozen at today's cost.`);
