// Product list from the "Amazon Data Base" Google Sheet (tab "Master sheet 1.0"), read with a Google service account.
// The sheet is the single source of truth for products: every sync replaces the program's product list with it.
// The service-account key lives outside the program folder and is never shown or logged.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('../infrastructure/database');
const settings = require('../infrastructure/settings');

const KEY_FILE = process.env.GOOGLE_KEY || path.join(store.dir, '..', 'google-key.json');
const SHEET_ID = process.env.PRODUCT_SHEET_ID || '1C4K3yhYSnem1gHkHjC1W9en_GeRCjH2EsmKwoqwna04';   // Amazon Data Base
const TAB = process.env.PRODUCT_SHEET_TAB || 'Master sheet 1.0';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = process.env.GOOGLE_SHEETS_API || 'https://sheets.googleapis.com';

// Column positions of "Master sheet 1.0" (A = 0), the same mapping the one-time migration used.
const COLUMNS = { country: 0, link: 1, fnsku: 2, sku_sahal: 3, sku: 4, asin: 5, name: 6, quantity: 7, orig_price: 8, discount_amount: 9, final_foreign: 10, price_egp: 11, price_egp_tax: 12, total_tax: 13, final_carrying: 14, cost: 15, price: 16, total_shipping: 17, carrying: 18, office: 19, tax: 20, ex_rate: 21, discount: 22, image_link: 24, account: 28 };
// The header cells those positions must hold; if someone moves a column, the sync stops instead of loading wrong numbers.
const EXPECTED = { 2: 'fnsku', 4: 'sku sahl new amazon', 5: 'asin', 7: 'quantity', 15: 'office price', 16: 'amazon selling price', 28: 'acount' };

function connection() {
  const managed = settings.get('google');
  if (managed) return managed;
  let key = null;
  if (fs.existsSync(KEY_FILE)) { try { key = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch {} }
  return { enabled: !!key, key, sheetId: SHEET_ID, tab: TAB };
}
const connected = () => { const c = connection(); return !!(c.enabled && c.key); };
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

async function accessToken() {
  const { key, enabled } = connection();
  if (!enabled || !key) throw new Error('ربط Google Sheets غير مفعّل');
  if (!key.client_email || !key.private_key) throw new Error('ملف مفتاح جوجل ناقص (ليس ملف مفتاح حساب خدمة)');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: key.client_email, scope: 'https://www.googleapis.com/auth/spreadsheets.readonly', aud: TOKEN_URL, iat: now, exp: now + 3600 });
  const assertion = unsigned + '.' + crypto.createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url');
  const res = await fetch(TOKEN_URL, { signal: AbortSignal.timeout(30000), method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`تسجيل الدخول عند جوجل: ${res.status} ${body.error_description || body.error || ''}`);
  return { token: body.access_token, email: key.client_email };
}

async function readProducts(headerOnly = false) {
  const connectionConfig = connection();
  const { token, email } = await accessToken();
  const res = await fetch(`${API}/v4/spreadsheets/${connectionConfig.sheetId}/values/${encodeURIComponent(`'${connectionConfig.tab.replace(/'/g, "''")}'!${headerOnly ? 'A1:AC1' : 'A:AC'}`)}?valueRenderOption=UNFORMATTED_VALUE`, { signal: AbortSignal.timeout(30000), headers: { Authorization: 'Bearer ' + token } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403 || res.status === 404) throw new Error(`لا أستطيع فتح الشيت. تأكد أنه مُشارَك مع ${email} (عرض فقط)`);
  if (!res.ok) throw new Error(`قراءة الشيت: ${res.status} ${(body.error && body.error.message) || ''}`);
  const rows = body.values || [];
  const header = (rows[0] || []).map(v => String(v ?? '').trim().toLowerCase());
  const moved = Object.entries(EXPECTED).filter(([i, name]) => header[i] !== name);
  if (moved.length) throw new Error('ترتيب أعمدة الشيت تغيّر (' + moved.map(([i, name]) => `العمود ${+i + 1} المفروض "${name}"`).join('، ') + '). لم يتم تحديث المنتجات');

  return rows;
}

async function testConnection() { await readProducts(true); return 'تم التحقق من قراءة الشيت وتوافق الأعمدة'; }

async function syncProducts() {
  const rows = await readProducts();
  const products = [];
  for (const r of rows.slice(1)) {
    const p = {};
    for (const [k, i] of Object.entries(COLUMNS)) if (r[i] !== undefined && r[i] !== '') p[k] = typeof r[i] === 'string' ? r[i].trim() : r[i];
    if (p.sku || p.fnsku || p.asin) products.push(p);
  }
  // Never wipe the list because of a bad read: refuse a sheet that suddenly has far fewer products.
  const current = store.db.prepare("SELECT COUNT(*) n FROM rows WHERE kind = 'product'").get().n;
  if (products.length < current * 0.8) throw new Error(`الشيت فيه ${products.length} منتج بس والبرنامج فيه ${current}. لم يتم التحديث احتياطاً — راجع الشيت`);

  const count = new Map(); for (const p of products) if (p.sku) count.set(String(p.sku), (count.get(String(p.sku)) || 0) + 1);
  const dupes = [...count].filter(([, n]) => n > 1).map(([s]) => s);   // listed so they can be fixed in the sheet; the first row of each wins
  const before = new Set(store.db.prepare("SELECT data FROM rows WHERE kind = 'product'").all().map(r => String(JSON.parse(r.data).sku || '').trim()));
  const added = products.filter(p => p.sku && !before.has(String(p.sku))).length;
  store.freezeOrderCosts();          // orders already in keep the cost they were sold at
  store.replaceKind('product', products);
  return `المنتجات: ${products.length} منتج من الشيت (${added} جديد)` + (dupes.length ? ` — تنبيه: ${dupes.length} SKU مكرر في الشيت (أول صف هو اللي بيتحسب): ${dupes.slice(0, 5).join('، ')}${dupes.length > 5 ? '…' : ''}` : '');
}

module.exports = { syncProducts, connected, connection, testConnection, KEY_FILE };
