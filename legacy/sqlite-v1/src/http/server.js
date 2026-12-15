const http = require('http');
const fs = require('fs');
const path = require('path');
const store = require('../infrastructure/database');
const logic = require('../domain/logic');
const { parseReport, parseDelimited, KEY, KEEP_OLD, DATE_FIELD } = require('../domain/importers');
const spapi = require('../integrations/amazon');
const sheets = require('../integrations/google-sheets');
const { db } = store;
const { T, N } = logic;

const config = require('../config');
const PORT = config.port;

// ---------- views (one per sheet tab) ----------
const VIEWS = require('./views')(store);

const num = v => { const n = typeof v === 'number' ? v : +String(v).replace(/,/g, ''); if (!isFinite(n)) throw fail(400, 'قيمة رقمية غير صحيحة'); return n; };
const fail = (status, message) => Object.assign(new Error(message), { status });
const { PASSWORD_RULE, setPassword, makeUser, checkPassword, userCount, publicUser, cookie, currentUser, validPassword, validUsername, PUBLIC, PENDING_OK, publicUser0, owner, login } = require('./auth')(db, config, fail);

// which stored field each editable column writes to
function applyEdit(view, id, field, value) {
  const d = store.derived();
  if (view === 'inventory') {
    if (sheets.connected()) throw fail(400, 'المنتجات مربوطة بشيت Amazon Data Base: عدّل من الشيت وهتتحدّث مع المزامنة');
    const map = { start: 'quantity', cost: 'cost', price: 'price' };
    if (field === 'account') { if (!['Axel', 'Novena'].includes(value)) throw fail(400, 'الحساب يجب أن يكون Axel أو Novena'); return store.patchRow('product', id, { account: value }); }
    if (map[field]) return store.patchRow('product', id, { [map[field]]: num(value) });
  } else if (view === 'shipments') {
    if (field === 'received' || field === 'problem') return store.patchRow('shipment', id, { [field]: num(value) });
    if (field === 'po') return store.patchRow('shipment', id, { po: T(value) });
  } else if (view === 'claims') {
    const r = d.returns.find(x => x.id === id);
    if (r && field === 'note') { store.setNote('claim', r.ukey, T(value)); return true; }
  } else if (view === 'reorder') {
    const i = d.inventory.find(x => x.id === id);
    if (i && field === 'ordered') { store.setNote('reorder', i.sku, T(value)); return true; }
  }
  throw fail(400, 'هذا الحقل غير قابل للتعديل');
}

// Pasted shipment lines: either Amazon's shipment file (with a header row) or plain "SKU <tab> quantity" lines.
function parseShipmentPaste(text) {
  const table = parseDelimited(text.trim(), text.includes('\t') ? '\t' : ',').filter(r => r.some(x => T(x)));
  if (!table.length) return [];
  const head = table[0].map(x => T(x).toLowerCase());
  const find = (...names) => head.findIndex(h => names.includes(h));
  let iSku = find('sku', 'merchant sku'), iQty = find('shipped', 'quantity', 'units', 'qty'), iTitle = find('title', 'product name'), iAsin = find('asin'), iFnsku = find('fnsku');
  let body = table.slice(1);
  if (iSku < 0 || iQty < 0) { iSku = 0; iQty = 1; iTitle = iAsin = iFnsku = -1; body = table; }
  const inv = new Map(store.derived().inventory.map(i => [i.sku, i]));
  return body.map(r => {
    const sku = T(r[iSku]), p = inv.get(sku) || {};
    return { sku, title: T(r[iTitle]) || p.name || '', asin: T(r[iAsin]) || p.asin || '', fnsku: T(r[iFnsku]) || p.fnsku || '', shipped: N(r[iQty]) };
  }).filter(r => r.sku && r.shipped > 0);
}

// ---------- routes ----------
const routes = {
  'POST /api/register': (req, body) => {
    if (!validUsername(body.username)) throw fail(400, 'أدخل اسم مستخدم من 3 إلى 32 حرفًا إنجليزيًا أو بريدًا إلكترونيًا صالحًا');
    if (!validPassword(body.password)) throw fail(400, PASSWORD_RULE);
    if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(body.username)) throw fail(400, 'اسم المستخدم مستخدم بالفعل');
    const first = userCount() === 0;
    db.exec('BEGIN');
    try {
      makeUser(body.username, T(body.name) || body.username, body.password, first ? 'owner' : 'member', first);
      if (!first) {
        const u = db.prepare('SELECT id FROM users WHERE username = ?').get(body.username);
        setPassword(u.id, body.password, true);
        db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(u.id);
      }
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    return first ? login(body.username, body.password) : { pendingApproval: true, message: 'تم إنشاء حسابك. انتظر تفعيل الأدمن ثم سجّل الدخول.' };
  },
  'GET /api/me': (req) => ({ user: req.user && publicUser0(req.user), needsSetup: userCount() === 0 }),
  'POST /api/setup': (req, body) => {
    if (userCount() > 0) throw fail(403, 'تم إعداد النظام من قبل');
    if (!validUsername(body.username)) throw fail(400, 'أدخل اسم مستخدم صالحًا أو بريدًا إلكترونيًا');
    if (!validPassword(body.password)) throw fail(400, PASSWORD_RULE);
    makeUser(body.username, T(body.name) || body.username, body.password, 'owner', true);
    return login(body.username, body.password);
  },
  'POST /api/login': (req, body) => login(T(body.username), String(body.password || '')),
  'POST /api/logout': (req) => { if (req.user) db.prepare('DELETE FROM sessions WHERE token = ?').run(req.user.token); return { ok: true, cookie: cookie('', 0) }; },
  'POST /api/password': (req, body) => {
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!checkPassword(u, String(body.old || ''))) throw fail(400, 'كلمة المرور الحالية غير صحيحة');
    if (!validPassword(body.new)) throw fail(400, PASSWORD_RULE);
    if (body.new === body.old) throw fail(400, 'اختر كلمة مرور مختلفة عن الحالية');
    setPassword(u.id, body.new, true);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(u.id, req.user.token);
    return { ok: true };
  },

  'GET /api/view': (req) => {
    const v = VIEWS[req.query.get('name')];
    if (!v) throw fail(404, 'غير موجود');
    if (v.ownerOnly) owner(req);
    return { cols: v.cols, canDelete: !!v.canDelete, rows: v.rows(store.derived()).map(r => { const o = { id: r.id }; for (const col of v.cols) o[col.k] = r[col.k]; return o; }) };
  },
  // goods (units and their cost) for everyone with a login: it shows no sales value or profit
  'GET /api/monthly': (req) => {
    if (!req.user.canDashboard) throw fail(403, 'ليس لديك صلاحية');
    const account = ['Axel', 'Novena'].includes(req.query.get('account')) ? req.query.get('account') : 'total';
    return logic.monthly(store.derived(), account);
  },
  'GET /api/goods': (req) => {
    const from = logic.parseDate(req.query.get('from')), to = logic.parseDate(req.query.get('to'));
    if (!from || !to) throw fail(400, 'حدد الفترة');
    return { from, to, rows: logic.goods(store.derived(), from, to) };
  },
  'GET /api/dashboard': (req) => {
    if (!req.user.canDashboard) throw fail(403, 'ليس لديك صلاحية');
    const from = logic.parseDate(req.query.get('from')), to = logic.parseDate(req.query.get('to'));
    if (!from || !to) throw fail(400, 'حدد الفترة');
    const fees=Object.fromEntries(['Axel','Novena'].map(account=>[account,store.financialCoverage(account,from,to)]));
    const rows=logic.dashboard(store.derived(),from,to);
    const profit=rows.find(row=>row.metric==='Net Profit');
    if(!fees.Axel.complete)profit.axel=null;
    if(!fees.Novena.complete)profit.novena=null;
    if(!fees.Axel.complete || !fees.Novena.complete)profit.total=null;
    return {from,to,rows,fees};
  },
  'POST /api/edit': (req, body) => { applyEdit(body.view, +body.id, body.field, body.value); return { ok: true }; },

  'POST /api/upload': (req, body) => {
    if(!['Axel','Novena'].includes(body.account))throw fail(400,'اختر الحساب صاحب التقرير');
    const parsed = parseReport(String(body.text || ''));
    if (!parsed) throw fail(400, 'لم أتعرف على نوع التقرير. الأنواع المدعومة: الطلبات، المرتجعات، المعاملات، التعويضات، أوامر الإزالة');
    const res = store.ingest(parsed.kind, parsed.rows.map(row=>({...row,account:body.account})), KEY[parsed.kind], KEEP_OLD[parsed.kind]);
    if (parsed.kind === 'orders' || parsed.kind === 'reimbursements') store.freezeOrderCosts();
    // the period the file really covers, so a report that stops earlier than expected is obvious
    const dates = parsed.rows.map(r => logic.parseDate(r[DATE_FIELD[parsed.kind]])).filter(Boolean).sort();
    const period = dates.length ? dates[0] + ' → ' + dates[dates.length - 1] : '';
    db.prepare('INSERT INTO uploads (at, user, kind, filename, added, updated, unchanged, period) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(new Date().toISOString(), req.user.username, parsed.kind, T(body.filename).slice(0, 200), res.added, res.updated, res.unchanged, period);
    store.refreshSummaries();
    return { kind: parsed.kind, period, ...res };
  },
  'GET /api/uploads': () => ({ rows: db.prepare('SELECT * FROM uploads ORDER BY id DESC LIMIT 200').all() }),
  'GET /api/sync': () => spapi.status(),
  // Is anything missing since COMPLETE_FROM? Per account: days with no order at all, gaps between settlement periods
  // (fees), the open period not yet settled, and how far the stock ledger and the other reports reach.
  'GET /api/coverage': () => {
    const from = spapi.COMPLETE_FROM, today = new Date().toISOString().slice(0, 10);
    const d = store.derived();
    const days = []; for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(today + 'T00:00:00Z'); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
    const raw = kind => db.prepare('SELECT data FROM rows WHERE kind = ?').all(kind).map(r => JSON.parse(r.data));
    const settlements = raw('transactions').filter(t => t.source === 'settlement');
    const out = [];
    for (const acc of ['Axel', 'Novena']) {
      const orderDays = new Set(d.orders.filter(o => o.account === acc).map(o => o.date));
      const noOrders = days.slice(0, -1).filter(x => !orderDays.has(x));
      // settlement periods of this account (a settlement's order lines tell which account it belongs to)
      const ids = new Map();
      for (const t of settlements) { if (!ids.has(t['settlement id'])) ids.set(t['settlement id'], { start: t['settlement start'], end: t['settlement end'], accounts: new Map() }); const a = (d.inventory.find(i => i.sku === String(t.sku || '').trim()) || {}).account; if (a) { const m = ids.get(t['settlement id']).accounts; m.set(a, (m.get(a) || 0) + 1); } }
      const periods = [...ids.values()].filter(p => [...p.accounts].sort((x, y) => y[1] - x[1])[0]?.[0] === acc).map(p => [p.start.slice(0, 10), p.end.slice(0, 10)]).sort();
      const gaps = []; let reach = null;
      for (const [s, e] of periods) { if (e < from) { reach = e; continue; } if (reach && s > reach) gaps.push(reach + ' → ' + s); if (!reach && s > from) gaps.push(from + ' → ' + s); reach = !reach || e > reach ? e : reach; }
      const last = (rows, f) => rows.map(f).filter(Boolean).sort().pop() || '';
      out.push({ account: acc,
        orders: { daysWithoutOrders: noOrders, last: last(d.orders.filter(o => o.account === acc), o => o.date) },
        fees: { coveredUntil: reach || '', gaps, openSince: reach && reach < today ? reach : '' },
        ledger: { from: d.ledger.filter(l => l.account === acc).map(l => l.date).filter(Boolean).sort()[0] || '', last: last(d.ledger.filter(l => l.account === acc), l => l.date) },
        returns: { last: last(d.returns.filter(r => r.account === acc), r => r.date) },
        reimbursements: { last: last(d.reimbursements.filter(r => r.account === acc), r => r.date) },
        fullPull: ['orders', 'returns', 'reimbursements', 'removals'].map(k => store.getNotes('backfill').has(acc + '|' + k + '|' + from) ? '' : k).filter(Boolean),
      });
    }
    return { from, today, accounts: out };
  },
  'POST /api/sync': (req) => { owner(req); spapi.syncAll(req.user.username).catch(error=>store.notify('','sync-error','تعذّر إتمام دورة المزامنة',{message:error.message})); return spapi.status(); },   // runs in the background; the page polls GET

  'POST /api/products': (req, body) => {
    if (sheets.connected()) throw fail(400, 'المنتجات مربوطة بشيت Amazon Data Base: أضف المنتج في الشيت وهيظهر مع المزامنة');
    const sku = T(body.sku);
    if (!sku) throw fail(400, 'SKU مطلوب');
    if (store.derived().inventory.some(i => i.sku === sku)) throw fail(400, 'هذا الـ SKU موجود بالفعل');
    if (!['Axel', 'Novena'].includes(body.account)) throw fail(400, 'اختر الحساب');
    store.insertRow('product', { sku, fnsku: T(body.fnsku), asin: T(body.asin), name: T(body.name), account: body.account, quantity: N(body.quantity), cost: N(body.cost), price: N(body.price), country: T(body.country), link: T(body.link) });
    return { ok: true };
  },
  'POST /api/shipments': (req, body) => {
    if (!['Axel', 'Novena'].includes(body.account)) throw fail(400, 'اختر الحساب');
    const date = logic.parseDate(body.date);
    if (!date) throw fail(400, 'أدخل التاريخ');
    const rows = parseShipmentPaste(String(body.text || ''));
    if (!rows.length) throw fail(400, 'لا توجد صفوف صالحة. الصق أعمدة SKU والكمية');
    for (const r of rows) store.insertRow('shipment', { account: body.account, po: T(body.po), date, ...r });
    return { added: rows.length };
  },

  'GET /api/users': (req) => { owner(req); return { rows: db.prepare('SELECT * FROM users ORDER BY id').all().map(publicUser) }; },
  'POST /api/users': (req, body) => {
    owner(req);
    if (!validUsername(body.username)) throw fail(400, 'أدخل اسم مستخدم صالحًا أو بريدًا إلكترونيًا');
    if (!validPassword(body.password)) throw fail(400, PASSWORD_RULE);
    if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(body.username)) throw fail(400, 'اسم المستخدم مستخدم بالفعل');
    makeUser(body.username, T(body.name) || body.username, body.password, 'member', !!body.canDashboard);
    return { ok: true };
  },
  'POST /api/users/update': (req, body) => {
    owner(req);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(+body.id);
    if (!u) throw fail(404, 'غير موجود');
    if (u.role === 'owner' && ('active' in body || 'canDashboard' in body)) throw fail(400, 'لا يمكن تغيير صلاحيات المالك');
    if ('canDashboard' in body) db.prepare('UPDATE users SET can_dashboard = ? WHERE id = ?').run(body.canDashboard ? 1 : 0, u.id);
    if ('active' in body) { db.prepare('UPDATE users SET active = ? WHERE id = ?').run(body.active ? 1 : 0, u.id); if (!body.active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id); }
    if ('password' in body) {
      if (u.role === 'owner') throw fail(400, 'المالك يغيّر كلمة مروره من صفحة «حسابي»');
      if (!validPassword(body.password)) throw fail(400, PASSWORD_RULE);
      setPassword(u.id, body.password, false);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    }
    return { ok: true };
  },
};
Object.assign(routes, require('./admin')({ store, spapi, sheets, owner, fail }));
Object.assign(routes, require('./notifications')({store,fail}));
routes['POST /api/sync/recent'] = req => { owner(req); spapi.syncRecent(req.user.username).catch(error=>store.notify('','sync-error','فشل التحديث الدوري',{message:error.message})); return spapi.status(); };
routes['GET /api/sync/runs'] = req => { owner(req); return {runs:db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 20').all()}; };

routes['GET /api/data-status'] = () => ({
  accounts:['Axel','Novena'].map(account=>({
    account,
    counts:db.prepare("SELECT kind,COUNT(*) count FROM rows WHERE json_extract(data,'$.account')=? GROUP BY kind").all(account),
    missingCosts:store.derived().orders.filter(o=>o.account===account&&!o.cancelled&&!o.productFound).length,
    jobs:db.prepare('SELECT status,COUNT(*) count FROM amazon_reports WHERE account=? GROUP BY status').all(account),
    lastPoll:store.getNotes('poll').get(account+'|success') || null,
    lastError:store.getNotes('poll').get(account+'|error') || null,
    fees:store.financialCoverage(account,spapi.COMPLETE_FROM,new Date().toISOString().slice(0,10)),
  })),
  unresolved:db.prepare("SELECT COUNT(*) n FROM rows WHERE kind NOT IN ('product','manual','shipment') AND COALESCE(json_extract(data,'$.account'),'')=''").get().n,
  historyFrom:spapi.COMPLETE_FROM,
  pollIntervalMs:config.pollIntervalMs,
  running:spapi.status().running,
});
routes['GET /api/account-summaries'] = req => {
  if(!req.user.canDashboard)throw fail(403,'ليس لديك صلاحية');
  store.refreshSummaries();
  return {accounts:db.prepare('SELECT * FROM account_summaries').all().map(r=>({...r,data:JSON.parse(r.data)}))};
};
// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const PUBLIC_DIR = path.join(__dirname, '../../public');
const HEADERS = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; frame-ancestors 'none'" };

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', ch => { size += ch.length; if (size > 80e6) { reject(fail(413, 'الملف كبير جداً')); req.destroy(); } else chunks.push(ch); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(fail(400, 'طلب غير صالح')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (status, obj, extra = {}) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...HEADERS, ...extra }); res.end(JSON.stringify(obj)); };
  try {
    if (url.pathname === '/healthz' && req.method === 'GET') {
      db.prepare('SELECT 1').get();
      return send(200, { status: 'ok' });
    }
    if (url.pathname.startsWith('/api/')) {
      const key = req.method + ' ' + url.pathname;
      const handler = routes[key];
      if (!handler) throw fail(404, 'غير موجود');
      // same-origin check for state-changing requests
      if (req.method !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw fail(403, 'طلب مرفوض');
      req.user = currentUser(req);
      req.query = url.searchParams;
      if (!PUBLIC.has(key) && !req.user) throw fail(401, 'سجّل الدخول أولاً');
      if (req.user && req.user.pending && !PENDING_OK.has(key)) throw fail(403, 'غيّر كلمة المرور أولاً');
      const out = await handler(req, req.method === 'GET' ? {} : await readBody(req)) || {};
      const { cookie: setCookie, ...rest } = out;
      return send(200, rest, setCookie !== undefined ? { 'Set-Cookie': setCookie } : {});
    }
    const file = path.normalize(path.join(PUBLIC_DIR, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, HEADERS); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...HEADERS });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!e.status) console.error(e);
    send(e.status || 500, { error: e.status ? e.message : 'حدث خطأ في الخادم', ...(e.extra || {}) });
  }
});
const timers = [];
const backup = () => { try { console.log('Backup:', store.dailyBackup()); } catch (error) { console.error('Backup failed:', error.message); } };
server.listen(PORT, config.host, () => {
  spapi.recover();
  console.log('Amazon app running on port', PORT);
  console.log('Data folder:', store.dir);
  if (config.backupsEnabled) {
    backup();
    timers.push(setInterval(backup, 3600000));
  }
  if (config.autoSync) {
    const auto = async () => {
      try { await spapi.syncAll(); } catch (error) { console.error('Sync failed:', error.message); }
    };
    timers.push(setTimeout(auto, 15000));
    timers.push(setInterval(auto, config.syncIntervalMs));
    const poll = () => {
      spapi.syncRecent().catch(error=>console.error('Polling failed:',error.message));
      const last=db.prepare('SELECT status,finished_at FROM sync_runs ORDER BY id DESC LIMIT 1').get();
      if(!spapi.status().running && last && ['partial','interrupted'].includes(last.status) && Date.now()-Date.parse(last.finished_at)>15*60000)auto();
    };
    timers.push(setTimeout(poll,30000));
    timers.push(setInterval(poll,config.pollIntervalMs));
  }
});
let stopping = false;
const shutdown = () => {
  if (stopping) return;
  stopping = true;
  for (const timer of timers) clearTimeout(timer);
  const deadline = setTimeout(() => process.exit(1), 25000);
  deadline.unref();
  server.close(() => {
    const finish = () => {
      if (spapi.status().running || spapi.status().pollRunning) return setTimeout(finish, 200);
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.close();
      clearTimeout(deadline);
      process.exit(0);
    };
    finish();
  });
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
module.exports = { server };
