const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const logic = require('../domain/logic');

const config = require('../config');
const dir = config.dataDir;
fs.mkdirSync(dir, { recursive: true });
const db = new DatabaseSync(path.join(dir, 'app.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 10000;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS rows (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ukey TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(kind, ukey));
CREATE TABLE IF NOT EXISTS notes (kind TEXT NOT NULL, ukey TEXT NOT NULL, value TEXT, PRIMARY KEY(kind, ukey));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT, salt TEXT NOT NULL, hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member', can_dashboard INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uploads (id INTEGER PRIMARY KEY, at TEXT, user TEXT, kind TEXT, filename TEXT, added INTEGER, updated INTEGER, unchanged INTEGER);
`);
db.exec(`
CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, at TEXT NOT NULL, account TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS notification_reads (user_id INTEGER NOT NULL, notification_id INTEGER NOT NULL, PRIMARY KEY(user_id,notification_id));
CREATE TABLE IF NOT EXISTS sync_runs (id INTEGER PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT, mode TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sync_logs (id INTEGER PRIMARY KEY, run_id INTEGER, at TEXT NOT NULL, account TEXT, text TEXT NOT NULL, ok INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS amazon_reports (job_key TEXT PRIMARY KEY, account TEXT NOT NULL, report_type TEXT NOT NULL, start_at TEXT NOT NULL, end_at TEXT NOT NULL, report_id TEXT, document_id TEXT, status TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS account_summaries (account TEXT PRIMARY KEY, computed_at TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS rows_account_kind ON rows(json_extract(data,'$.account'),kind);
CREATE INDEX IF NOT EXISTS notifications_at ON notifications(id DESC);
CREATE INDEX IF NOT EXISTS sync_logs_run ON sync_logs(run_id,id);
CREATE VIEW IF NOT EXISTS account_records AS SELECT id,kind,ukey,COALESCE(json_extract(data,'$.account'),'Unclassified') AS account,data FROM rows;
`);

if (!db.prepare('PRAGMA table_info(uploads)').all().some(col => col.name === 'period')) db.exec('ALTER TABLE uploads ADD COLUMN period TEXT');
// Recover provenance only when every historical upload of a kind belongs to one known API account.
if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get('account-provenance-v1')) {
  db.exec('BEGIN');
  try {
    for (const kind of ['orders','returns','reimbursements','removals','transactions','ledger']) {
      const logs = db.prepare('SELECT filename FROM uploads WHERE kind=?').all(kind);
      const owners = new Set(logs.map(r => /^API (Axel|Novena)(?: settlement)?$/.exec(r.filename || '')?.[1] || 'unknown'));
      const inferred = owners.size === 1 && !owners.has('unknown') ? [...owners][0] : '';
      for (const row of db.prepare('SELECT id,ukey,data FROM rows WHERE kind=?').all(kind)) {
        const data = JSON.parse(row.data);
        const account = data.account || inferred;
        if (!account) continue; // Unresolved rows stay intact for manual reconciliation.
        data.account = account;
        const key = row.ukey.startsWith(account + '::') ? row.ukey : account + '::' + row.ukey;
        db.prepare('UPDATE rows SET data=?,ukey=? WHERE id=?').run(JSON.stringify(data),key,row.id);
        db.prepare("UPDATE notes SET ukey=? WHERE kind='order-cost' AND ukey=?").run(key,row.ukey);
      }
    }
    db.prepare('INSERT INTO schema_migrations VALUES (?,?)').run('account-provenance-v1',new Date().toISOString());
    db.exec('COMMIT');
  } catch(error) { db.exec('ROLLBACK'); throw error; }
}
const userCols = db.prepare('PRAGMA table_info(users)').all().map(col => col.name);
for (const [name, type] of [['password_changed_at', 'INTEGER'], ['totp_secret', 'TEXT'], ['totp_enabled', 'INTEGER NOT NULL DEFAULT 0'], ['totp_last', 'INTEGER']]) {
  if (!userCols.includes(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
}

// One-time recovery: for a short while the app looked for its data under %LOCALAPPDATA% and, finding nothing, started an
// empty database there in which the owner account was created again. Bring that account (password + two-step setup) over,
// then set the stray file aside. Only an empty stray database is ever taken from, and only its accounts.
function importStrayAccounts() {
  const stray = process.env.LEGACY_DB || (!process.env.DATA_DIR && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'AmazonManager', 'data', 'app.db'));
  if (!stray || !fs.existsSync(stray)) return;
  const old = new DatabaseSync(stray);
  let users = [];
  try {
    const cols = old.prepare('PRAGMA table_info(users)').all().map(col => col.name);
    if (!cols.includes('totp_enabled')) return;   // not a database this version created
    const empty = old.prepare('SELECT COUNT(*) n FROM rows').get().n === 0;
    if (empty) users = old.prepare('SELECT * FROM users').all();
    old.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } finally { old.close(); }
  if (!users.some(u => u.role === 'owner')) return;
  db.exec('BEGIN');
  db.exec('DELETE FROM sessions; DELETE FROM users;');
  const ins = db.prepare('INSERT INTO users (id, username, name, salt, hash, role, can_dashboard, active, password_changed_at, totp_secret, totp_enabled, totp_last) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const u of users) ins.run(u.id, u.username, u.name, u.salt, u.hash, u.role, u.can_dashboard, u.active, u.password_changed_at, u.totp_secret, u.totp_enabled, u.totp_last);
  db.exec('COMMIT');
  fs.renameSync(stray, stray + '.imported');
  console.log(`Imported ${users.length} account(s) from ${stray}`);
}
try { importStrayAccounts(); } catch (e) { try { db.exec('ROLLBACK'); } catch {} console.error('Account import skipped:', e.message); }

// One consistent copy of the database per day, next to the data folder; the newest 14 are kept.
function dailyBackup(force = false) {
  const backups = config.backupDir;
  fs.mkdirSync(backups, { recursive: true });
  const key = path.join(dir,'settings.key');
  if (fs.existsSync(key)) { fs.copyFileSync(key,path.join(backups,'settings.key')); fs.chmodSync(path.join(backups,'settings.key'),0o600); }
  const file = path.join(backups, `app-${new Date().toISOString().slice(0, 10)}${force ? '-'+Date.now() : ''}.db`);
  if (!fs.existsSync(file)) db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const old = fs.readdirSync(backups).filter(f => /^app-\d{4}-\d{2}-\d{2}(?:-\d+)?\.db$/.test(f)).sort((a,b)=>fs.statSync(path.join(backups,a)).mtimeMs-fs.statSync(path.join(backups,b)).mtimeMs).slice(0, -config.backupRetention);
  for (const f of old) fs.unlinkSync(path.join(backups, f));
  return file;
}

// kinds: product, shipment, manual (app-managed) / orders, returns, transactions, reimbursements, removals (Amazon reports)
// fbastock / listing: Amazon's own stock count and listing price per SKU, replaced on every sync
const KINDS = ['product', 'shipment', 'manual', 'orders', 'returns', 'transactions', 'reimbursements', 'removals', 'fbastock', 'listing', 'ledger'];
const STORE_KEY = { product: 'products', shipment: 'shipments', manual: 'manual' };

let cache = null;
let cacheDataVersion = null;
const invalidate = () => { cache = null; };
function notify(account, kind, title, detail = {}) {
  if(kind==='sync-error' && db.prepare("SELECT 1 FROM notifications WHERE account=? AND kind=? AND title=? AND at>? LIMIT 1").get(account || '',kind,title,new Date(Date.now()-3600000).toISOString()))return;
  return db.prepare('INSERT INTO notifications(at,account,kind,title,detail) VALUES (?,?,?,?,?)').run(new Date().toISOString(),account || '',kind,title,JSON.stringify(detail));
}

function loadStore() {
  const store = {};
  for (const k of KINDS) store[STORE_KEY[k] || k] = [];
  // unit cost of each order line as it was when the order came in (see freezeOrderCosts)
  store.orderCosts = new Map(db.prepare("SELECT ukey, value FROM notes WHERE kind = 'order-cost'").all().map(r => [r.ukey, +r.value]));
  for (const r of db.prepare('SELECT id, kind, ukey, data FROM rows ORDER BY id').all()) {
    const o = JSON.parse(r.data); o.id = r.id; o.ukey = r.ukey;
    store[STORE_KEY[r.kind] || r.kind].push(o);
  }
  return store;
}
function derived() {
  const version=db.prepare('PRAGMA data_version').get().data_version;
  if(version!==cacheDataVersion){cache=null;cacheDataVersion=version;}
  if (!cache) cache = logic.build(loadStore());
  return cache;
}

const sel = db.prepare('SELECT id, data FROM rows WHERE kind = ? AND ukey = ?');
const ins = db.prepare('INSERT INTO rows (kind, ukey, data) VALUES (?, ?, ?)');
const upd = db.prepare('UPDATE rows SET data = ? WHERE id = ?');

// Insert report rows; a row whose key already exists replaces the old one (e.g. an order going Pending -> Shipped).
// keepOld(old, new) lets a kind refuse a stale copy (an older export of the same order line).
function ingest(kind, rows, keyFn, keepOld) {
  const res = { added: 0, updated: 0, unchanged: 0, fields: {} };
  const seen = new Map();
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      let key = keyFn(row);
      if (row.account) key = row.account + '::' + key;
      // these two have no unique line id, so a key repeated inside one file is a real second line, not a duplicate
      if (kind === 'transactions' || kind === 'orders' || kind === 'ledger') { const n = (seen.get(key) || 0) + 1; seen.set(key, n); key += '#' + n; }
      const data = JSON.stringify(row);
      const old = sel.get(kind, key);
      if (!old) { ins.run(kind, key, data); res.added++; }
      else if (old.data !== data && !(keepOld && keepOld(JSON.parse(old.data), row))) {
        // remember which columns differ, so "changed" can be explained instead of guessed at
        const before = JSON.parse(old.data);
        for (const f of new Set([...Object.keys(before), ...Object.keys(row)])) if (String(before[f] ?? '') !== String(row[f] ?? '')) res.fields[f] = (res.fields[f] || 0) + 1;
        upd.run(data, old.id); res.updated++;
      }
      else res.unchanged++;
    }
    if (res.added || res.updated) notify(rows[0]?.account,kind,`${kind}: ${res.added} جديد، ${res.updated} تحديث`,{ added:res.added, updated:res.updated, fields:res.fields });
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  invalidate();
  return res;
}

function insertRow(kind, data) {
  const r = ins.run(kind, crypto.randomUUID(), JSON.stringify(data));
  invalidate();
  return Number(r.lastInsertRowid);
}
function patchRow(kind, id, patch) {
  const row = db.prepare('SELECT data FROM rows WHERE id = ? AND kind = ?').get(id, kind);
  if (!row) return false;
  upd.run(JSON.stringify({ ...JSON.parse(row.data), ...patch }), id);
  invalidate();
  return true;
}
// Replaces every row of one kind in a single transaction (used for the product list, which the Google Sheet owns).
function replaceKind(kind, rows) {
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM rows WHERE kind = ?').run(kind);
    for (const r of rows) ins.run(kind, crypto.randomUUID(), JSON.stringify(r));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  invalidate();
}

// Records today's unit cost on every order line that has none yet, so a later change of a product's cost in the sheet
// only affects sales made after it. Lines whose product is unknown are left open until the product exists.
function freezeOrderCosts() {
  const d = derived();
  const put = db.prepare("INSERT OR IGNORE INTO notes (kind, ukey, value) VALUES ('order-cost', ?, ?)");
  let n = 0;
  db.exec('BEGIN');
  try {
    for (const o of d.orders) if (!o.costFrozen && o.productFound) { put.run(o.ukey, String(o.unitCost)); n++; }
    for (const r of d.reimbursements) if (!r.costFrozen && r.productFound) { put.run('reimb|' + r.ukey, String(r.cost)); n++; }
    db.exec('COMMIT');
  }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  if (n) invalidate();
  return n;
}

// Replaces one account's rows of a snapshot kind (what Amazon reports now replaces what it reported last time).
function replaceKindFor(kind, account, rows) {
  const stable = value => { const {at,id,ukey,...rest}=value; return JSON.stringify(rest); };
  const before = db.prepare("SELECT data FROM rows WHERE kind=? AND json_extract(data,'$.account')=?").all(kind,account).map(r=>stable(JSON.parse(r.data))).sort();
  const after = rows.map(stable).sort();
  if (JSON.stringify(before) === JSON.stringify(after)) return {changed:false};
  db.exec('BEGIN');
  try {
    db.prepare("DELETE FROM rows WHERE kind = ? AND json_extract(data, '$.account') = ?").run(kind, account);
    for (const r of rows) ins.run(kind, crypto.randomUUID(), JSON.stringify(r));
    notify(account,kind,`${kind}: تم تحديث بيانات ${rows.length} منتج`,{ count:rows.length });
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  invalidate();
  return {changed:true};
}

function deleteRow(kind, id) {
  db.prepare('DELETE FROM rows WHERE id = ? AND kind = ?').run(id, kind);
  invalidate();
}

const getNotes = kind => new Map(db.prepare('SELECT ukey, value FROM notes WHERE kind = ?').all(kind).map(r => [r.ukey, r.value]));
const setNote = (kind, ukey, value) => db.prepare('INSERT INTO notes (kind, ukey, value) VALUES (?, ?, ?) ON CONFLICT(kind, ukey) DO UPDATE SET value = excluded.value').run(kind, ukey, String(value ?? ''));

function refreshSummaries() {
  const d=derived(), dates=d.orders.map(o=>o.date).filter(Boolean).sort();
  const from=dates[0] || new Date().toISOString().slice(0,10), to=new Date().toISOString().slice(0,10);
  const metrics=logic.dashboard(d,from,to);
  const save=db.prepare('INSERT INTO account_summaries VALUES (?,?,?) ON CONFLICT(account) DO UPDATE SET computed_at=excluded.computed_at,data=excluded.data');
  for(const account of ['Axel','Novena']) {
    const missingCosts=d.orders.filter(o=>o.account===account&&!o.cancelled&&!o.productFound).length;
    const historyStatus=db.prepare('SELECT status FROM sync_runs ORDER BY id DESC LIMIT 1').get()?.status || 'not-started';
    const fees=financialCoverage(account,from,to);
    const summary={from,to,missingCosts,historyStatus,fees,profitComplete:missingCosts===0 && historyStatus==='completed' && fees.complete,costSource:getNotes('product-source').get('snapshot') ? JSON.parse(getNotes('product-source').get('snapshot')) : null,metrics:metrics.map(r=>({metric:r.metric,value:r.metric==='Net Profit' && !fees.complete ? null : r[account.toLowerCase()]}))};
    save.run(account,new Date().toISOString(),JSON.stringify(summary));
  }
}
function financialCoverage(account,from,to) {
  const periods=db.prepare("SELECT DISTINCT json_extract(data,'$.settlement start') start,json_extract(data,'$.settlement end') end FROM rows WHERE kind='transactions' AND json_extract(data,'$.account')=? AND json_extract(data,'$.source')='settlement' ORDER BY start").all(account).filter(p=>p.start&&p.end);
  let cursor=Date.parse(from+'T00:00:00Z');
  const end=Date.parse(to+'T00:00:00Z')+86400000;
  for(const p of periods){const a=Date.parse(p.start),b=Date.parse(p.end);if(b<=cursor)continue;if(a>cursor)break;cursor=Math.max(cursor,b);}
  return {first:periods[0]?.start || null,last:periods.map(p=>p.end).sort().pop() || null,complete:cursor>=end};
}
module.exports = { db, dir, dailyBackup, derived, ingest, insertRow, patchRow, deleteRow, replaceKind, replaceKindFor, freezeOrderCosts, getNotes, setNote, invalidate, notify, refreshSummaries, financialCoverage };
