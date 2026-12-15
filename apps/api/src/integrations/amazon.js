const freshness=require('../services/source-freshness');
// Amazon Selling Partner API sync: requests the same reports that are otherwise uploaded by hand and feeds them
// through the same importers. Read-only towards Amazon. Credentials come from a file outside the program folder.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const store = require('../repositories/data.repository');
const sheets = require('./google-sheets');
const settings = require('../repositories/settings.repository');
const logic = require('@axel/domain');
const {
  parseReport,
  parseDelimited,
  KEY,
  KEEP_OLD,
  DATE_FIELD
} = require('@axel/domain/src/importers');
const KEYS_FILE = process.env.AMAZON_KEYS || path.join(store.dir, '..', 'amazon-keys.json');
const LWA = process.env.LWA_ENDPOINT || 'https://api.amazon.com/auth/o2/token';
const API = process.env.SPAPI_ENDPOINT || 'https://sellingpartnerapi-eu.amazon.com'; // Egypt is served by the Europe region
const MARKETPLACE = 'ARBP9OOSHTCHU'; // Amazon.eg
const POLL_MS = +process.env.SPAPI_POLL_MS || 20000;
const THROTTLE_SCALE = +process.env.SPAPI_THROTTLE_SCALE || 1; // tests shorten the waits
const DAYS = 30; // Amazon limits most of these reports to about a month per request

const REPORTS = [['orders', 'GET_FLAT_FILE_ALL_ORDERS_DATA_BY_LAST_UPDATE_GENERAL'], ['returns', 'GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA'], ['reimbursements', 'GET_FBA_REIMBURSEMENTS_DATA'], ['removals', 'GET_FBA_FULFILLMENT_REMOVAL_ORDER_DETAIL_DATA']];
// Fees and refunds: Amazon does not let the date-range transaction report be requested through the API, so they are read
// from the settlement reports Amazon generates by itself for every payout period.
const SETTLEMENT = 'GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2';
// Everything from this date must be complete. The owner calculates from September 2026; August is included because
// September has returns, refunds and reimbursements of orders sold in August.
const COMPLETE_FROM = process.env.AMAZON_HISTORY_FROM || '2024-11-02';
const oldestLedger = new Date();
oldestLedger.setUTCMonth(oldestLedger.getUTCMonth() - 18);
oldestLedger.setUTCDate(oldestLedger.getUTCDate() + 1);
const LEDGER_FROM = new Date(Math.max(Date.parse(COMPLETE_FROM), +oldestLedger)).toISOString().slice(0, 10);
const TEMPLATE = {
  _readme: 'Paste the three values for each account between the quotes. Keep this file private: anyone who has it can read your Amazon data. Leave an account empty to skip it.',
  accounts: [{
    name: 'Novena',
    clientId: '',
    clientSecret: '',
    refreshToken: ''
  }, {
    name: 'Axel',
    clientId: '',
    clientSecret: '',
    refreshToken: ''
  }]
};
function ensureKeysFile() {
  // Explicit paths may be mounted read-only; absent credentials mean disconnected.
  if (!process.env.AMAZON_KEYS && !fs.existsSync(KEYS_FILE)) fs.writeFileSync(KEYS_FILE, JSON.stringify(TEMPLATE, null, 2));
  return KEYS_FILE;
}
async function readAccounts() {
  const managed = (await settings.get('amazon')) || {};
  ensureKeysFile();
  let cfg = {
    accounts: []
  };
  try {
    if (fs.existsSync(KEYS_FILE)) cfg = JSON.parse(fs.readFileSync(KEYS_FILE, 'utf8').replace(/^﻿/, ''));
  } catch {
    throw new Error('ملف المفاتيح فيه خطأ في الصيغة (علامة تنصيص أو فاصلة ناقصة)');
  }
  return [...new Map([...(cfg.accounts || []), ...Object.values(managed)].map(a => [a.name, a])).values()].map(a => ({
    name: String(a.name || '').trim(),
    clientId: String(a.clientId || '').trim(),
    clientSecret: String(a.clientSecret || '').trim(),
    refreshToken: String(a.refreshToken || '').trim()
  })).map(a => ({
    ...a,
    ready: !!(a.clientId && a.clientSecret && a.refreshToken),
    hints: shapeHints(a)
  }));
}
// Checks only the shape of each value (prefix, stray characters) so a paste mistake can be pointed out without showing the value.
function shapeHints(a) {
  const hints = [];
  if (!a.clientId && !a.clientSecret && !a.refreshToken) return hints;
  if (a.clientId && !a.clientId.startsWith('amzn1.application-oa2-client.')) hints.push('clientId لا يبدأ بـ amzn1.application-oa2-client. — تأكد أنه الـ Client identifier وليس رقم التطبيق (App ID)');
  if (a.refreshToken && !a.refreshToken.startsWith('Atzr|')) hints.push('refreshToken لا يبدأ بـ Atzr| — غالباً قيمة أخرى وُضعت مكانه');
  if (a.clientSecret.startsWith('Atzr|')) hints.push('clientSecret يبدأ بـ Atzr| — هذا هو الـ Refresh Token وُضع في خانة الـ Secret');
  if (a.clientSecret.startsWith('amzn1.application')) hints.push('clientSecret يبدو أنه الـ Client ID مكرراً');
  if (a.clientSecret && a.clientSecret.length < 30) hints.push('clientSecret قصير جداً — ربما نُسخ ناقصاً أو نُسخت النجوم بدل القيمة');
  if (/\*{3,}/.test(a.clientSecret)) hints.push('clientSecret فيه نجوم *** — اضغط View في صفحة أمازون لإظهار القيمة ثم انسخها');
  for (const [k, v] of [['clientId', a.clientId], ['clientSecret', a.clientSecret], ['refreshToken', a.refreshToken]]) if (/[\s"']/.test(v)) hints.push(`${k} فيه مسافة أو علامة تنصيص داخل القيمة`);
  return hints;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Amazon's error bodies are safe to show; our own request (which carries the secrets) is never logged.
async function json(res, what) {
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = {};
  }
  if (!res.ok) {
    const detail = body.error_description || body.errors && body.errors[0] && body.errors[0].message || text.slice(0, 200);
    throw new Error(`${what}: ${res.status} ${detail}`);
  }
  return body;
}
async function accessToken(acc) {
  const res = await fetch(LWA, {
    signal: AbortSignal.timeout(30000),
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: acc.refreshToken,
      client_id: acc.clientId,
      client_secret: acc.clientSecret
    })
  });
  return (await json(res, 'تسجيل الدخول عند أمازون')).access_token;
}

// Amazon's access token lasts one hour and a first full sync can take longer, so every request asks this for the token:
// it renews after 45 minutes, or at once when Amazon answers "access denied".
function tokenFor(acc) {
  let value = null,
    at = 0;
  const get = async () => {
    if (!value || Date.now() - at > 45 * 60000) {
      value = await accessToken(acc);
      at = Date.now();
    }
    return value;
  };
  get.account = acc.name;
  get.renew = async () => {
    value = null;
    return await get();
  };
  return get;
}

// Amazon limits how fast each kind of request may be sent; when it answers 429 (too many requests) wait and try again,
// waiting longer each time (2, 4, 8, 16, 32, then 65 seconds).
const operationQueues = new Map();
async function spCall(token, method, url, body) {
  const operation = method === 'POST' && url === '/reports/2021-06-30/reports' ? 'create' : method === 'GET' && url.startsWith('/reports/2021-06-30/documents/') ? 'document' : null;
  if (!operation) return await spRequest(token, method, url, body);
  const key = (token.account || 'default') + '|' + operation;
  const previous = operationQueues.get(key) || Promise.resolve();
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  operationQueues.set(key, gate);
  await previous;
  try {
    return await spRequest(token, method, url, body);
  } finally {
    release();
    if (operationQueues.get(key) === gate) operationQueues.delete(key);
  }
}
async function spRequest(token, method, url, body) {
  let renewed = false;
  for (let attempt = 0;; attempt++) {
    const value = typeof token === 'function' ? await token() : token;
    let res;
    try {
      res = await fetch(API + url, {
        signal: AbortSignal.timeout(30000),
        method,
        headers: {
          'x-amz-access-token': value,
          'Content-Type': 'application/json'
        },
        body: body && JSON.stringify(body)
      });
    } catch (error) {
      if (method !== 'GET' || attempt >= 3) throw error;
      await sleep(2000 * 2 ** attempt * THROTTLE_SCALE);
      continue;
    }
    if (method === 'GET' && [500, 502, 503, 504].includes(res.status) && attempt < 3) {
      await sleep(2000 * 2 ** attempt * THROTTLE_SCALE);
      continue;
    }
    if (res.status === 403 && typeof token === 'function' && !renewed) {
      renewed = true;
      await token.renew();
      continue;
    } // expired token: renew once
    if (res.status !== 429 || attempt >= 8) return res;
    const rate = Number(res.headers.get('x-amzn-RateLimit-Limit'));
    const retry = Number(res.headers.get('retry-after'));
    const delay = retry > 0 ? retry * 1000 : rate > 0 ? Math.ceil(1000 / rate) : Math.min(2000 * 2 ** attempt, 60000);
    await sleep(Math.min(delay, 120000) * THROTTLE_SCALE);
  }
}
async function download(token, documentId) {
  const doc = await json(await spCall(token, 'GET', '/reports/2021-06-30/documents/' + documentId), 'تنزيل التقرير');
  const file = await fetch(doc.url, {
    signal: AbortSignal.timeout(120000)
  });
  if (!file.ok) throw new Error('تنزيل ملف التقرير: ' + file.status);
  let buf = Buffer.from(await file.arrayBuffer());
  if (doc.compressionAlgorithm === 'GZIP') buf = zlib.gunzipSync(buf);
  const charset = (/charset=([\w-]+)/i.exec(file.headers.get('content-type') || '') || [])[1] || 'utf-8';
  try {
    return new TextDecoder(charset.toLowerCase().replace(/^cp/, 'windows-')).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

// Imports every settlement report Amazon has ready that was not imported before. Each report is one payout period.
async function syncSettlements(token, account, user) {
  const done = await store.getNotes('settlement-report');
  let url = `/reports/2021-06-30/reports?reportTypes=${SETTLEMENT}&processingStatuses=DONE&pageSize=100`;
  const reports = [];
  for (let page = 0; url && page < 5; page++) {
    const list = await json(await spCall(token, 'GET', url), 'تقارير التسوية');
    reports.push(...(list.reports || []));
    url = list.nextToken ? `/reports/2021-06-30/reports?nextToken=${encodeURIComponent(list.nextToken)}` : null;
  }
  if (url) throw new Error('قائمة التسويات تجاوزت حد الصفحات؛ لم يتم اعتبارها مكتملة');
  const fresh = reports.filter(r => !done.has(account + '|' + r.reportId)).sort((a, b) => String(a.dataStartTime).localeCompare(String(b.dataStartTime)));
  let added = 0,
    updated = 0;
  const periods = [];
  for (const r of fresh) {
    const parsed = parseReport(await download(token, r.reportDocumentId));
    if (!parsed || !parsed.settlement) throw new Error('تقرير تسوية بشكل غير متوقع');
    const res = await store.ingest('transactions', parsed.rows.map(row => ({
      ...row,
      account
    })), KEY.transactions);
    const period = `${String(r.dataStartTime).slice(0, 10)} → ${String(r.dataEndTime).slice(0, 10)}`;
    await store.db.prepare('INSERT INTO uploads (at, user, kind, filename, added, updated, unchanged, period) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(new Date().toISOString(), user, 'transactions', `API ${account} settlement`, res.added, res.updated, res.unchanged, period);
    await store.setNote('settlement-report', account + '|' + r.reportId, period);
    added += res.added;
    updated += res.updated;
    periods.push(period);
    await sleep(Math.min(POLL_MS, 2000));
  }
  return fresh.length ? `transactions: ${fresh.length} تقرير تسوية جديد، ${added} معاملة جديدة (${periods[0].slice(0, 10)} → ${periods[periods.length - 1].slice(-10)})` : `transactions: لا توجد تقارير تسوية جديدة (${reports.length} مستوردة من قبل)`;
}
async function fetchReport(token, reportType, start, end) {
  const account = token.account;
  const jobKey = [account, reportType, start, end].join('|');
  let job = await store.db.prepare('SELECT * FROM amazon_reports WHERE job_key=?').get(jobKey);
  if (job?.status === 'DONE' && job.document_id) return await download(token, job.document_id);
  if (job?.status === 'CANCELLED') return null;
  if (!job?.report_id || job.status === 'FATAL') {
    const created = await json(await spCall(token, 'POST', '/reports/2021-06-30/reports', {
      reportType,
      marketplaceIds: [MARKETPLACE],
      dataStartTime: start,
      dataEndTime: end
    }), 'طلب التقرير');
    await store.db.prepare('INSERT INTO amazon_reports VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(job_key) DO UPDATE SET report_id=excluded.report_id,document_id=NULL,status=excluded.status,updated_at=excluded.updated_at').run(jobKey, account, reportType, start, end, created.reportId, null, 'IN_QUEUE', new Date().toISOString());
    job = {
      report_id: created.reportId
    };
  }
  for (let i = 0; i < 90; i++) {
    const report = await json(await spCall(token, 'GET', '/reports/2021-06-30/reports/' + job.report_id), 'متابعة التقرير');
    await store.db.prepare('UPDATE amazon_reports SET status=?,document_id=?,updated_at=? WHERE job_key=?').run(report.processingStatus, report.reportDocumentId || null, new Date().toISOString(), jobKey);
    if (report.processingStatus === 'DONE') return await download(token, report.reportDocumentId);
    if (report.processingStatus === 'CANCELLED') return null;
    if (report.processingStatus === 'FATAL') throw new Error('Amazon report FATAL: ' + reportType);
    await sleep(POLL_MS);
  }
  throw new Error('التقرير قيد المعالجة عند أمازون وسيتم استكماله لاحقًا');
}
const state = {
  running: false,
  pollRunning: false,
  startedAt: null,
  finishedAt: null,
  log: []
};
let runId = null;
let runWorkspaceId = require('../config').defaultWorkspaceId;
const say = async (account, text, ok = true) => {
  const at = new Date().toISOString();
  state.log.push({
    at,
    account,
    text,
    ok
  });
  await store.db.prepare('INSERT INTO sync_logs(run_id,at,account,text,ok) VALUES (?,?,?,?,?)').run(runId, at, account, text, ok ? 1 : 0);
  if (!ok) await store.notify(account, 'sync-error', 'فشل تحديث ' + account, {
    message: text
  },runWorkspaceId);
};

// Inbound shipments straight from Amazon: for every SKU in every shipment, how many units were sent and how many
// Amazon has counted as received. Replaces typing "received" by hand.
async function syncShipments(token, account) {
  const statuses = 'WORKING,READY_TO_SHIP,SHIPPED,IN_TRANSIT,DELIVERED,CHECKED_IN,RECEIVING,CLOSED,CANCELLED,DELETED,ERROR';
  let url = '/fba/inbound/v0/shipments?MarketplaceId=' + MARKETPLACE + '&QueryType=DATE_RANGE&ShipmentStatusList=' + statuses + '&LastUpdatedAfter=' + encodeURIComponent(COMPLETE_FROM + 'T00:00:00Z') + '&LastUpdatedBefore=' + encodeURIComponent(new Date().toISOString());
  const shipments = new Map(),
    listTokens = new Set();
  for (let page = 0; url && page < 1000; page++) {
    const p = (await json(await spCall(token, 'GET', url), 'قائمة الشحنات')).payload;
    if (!Array.isArray(p?.ShipmentData)) throw new Error('شكل قائمة الشحنات غير متوقع');
    for (const sh of p.ShipmentData) shipments.set(sh.ShipmentId, sh);
    if (p.NextToken && listTokens.has(p.NextToken)) throw new Error('تكررت صفحة الشحنات');
    if (p.NextToken) listTokens.add(p.NextToken);
    url = p.NextToken ? '/fba/inbound/v0/shipments?MarketplaceId=' + MARKETPLACE + '&QueryType=NEXT_TOKEN&NextToken=' + encodeURIComponent(p.NextToken) : null;
  }
  if (url) throw new Error('لم تكتمل قائمة الشحنات');
  await say(account, 'shipments: تم العثور على ' + shipments.size + ' شحنة؛ يتم حفظ كل شحنة فور اكتمالها');
  const checked = await store.getNotes('shipment-sync');
  let completed = 0,
    failed = 0,
    added = 0,
    updated = 0;
  for (const sh of shipments.values()) {
    const checkpoint = account + '|' + sh.ShipmentId;
    const previous = checked.has(checkpoint) ? JSON.parse(checked.get(checkpoint)) : null;
    if (previous && previous.status === sh.ShipmentStatus && /^(CLOSED|CANCELLED|DELETED)$/.test(sh.ShipmentStatus) && Date.now() - Date.parse(previous.at) < 86400000) {
      completed++;
      continue;
    }
    try {
      const rows = [],
        tokens = new Set();
      let next = '/fba/inbound/v0/shipments/' + encodeURIComponent(sh.ShipmentId) + '/items';
      for (let page = 0; next && page < 1000; page++) {
        const p = (await json(await spCall(token, 'GET', next), 'محتويات الشحنة')).payload;
        if (!Array.isArray(p?.ItemData)) throw new Error('شكل محتويات الشحنة غير متوقع');
        for (const item of p.ItemData) {
          if (item.ShipmentId && item.ShipmentId !== sh.ShipmentId) throw new Error('صفحة محتويات تخص شحنة مختلفة');
          const key = account + '::api|' + sh.ShipmentId + '|' + item.SellerSKU;
          const old = await store.db.prepare("SELECT data FROM rows WHERE kind='shipment' AND ukey=?").get(key);
          const named = /\((\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(sh.ShipmentName || '');
          const namedDate = named ? +named[2] > 12 ? logic.parseDate(named[3] + '-' + named[1] + '-' + named[2]) : logic.parseDate(named[1] + '/' + named[2] + '/' + named[3]) : null;
          rows.push({
            source: 'api',
            account,
            po: sh.ShipmentId,
            name: sh.ShipmentName || '',
            status: sh.ShipmentStatus || '',
            sku: item.SellerSKU,
            fnsku: item.FulfillmentNetworkSKU || '',
            shipped: item.QuantityShipped || 0,
            received: item.QuantityReceived || 0,
            date: namedDate || (old ? logic.parseDate(JSON.parse(old.data).date) : null)
          });
        }
        if (p.NextToken && tokens.has(p.NextToken)) throw new Error('تكررت صفحة محتويات الشحنة');
        if (p.NextToken) tokens.add(p.NextToken);
        next = p.NextToken ? '/fba/inbound/v0/shipmentItems?MarketplaceId=' + MARKETPLACE + '&QueryType=NEXT_TOKEN&NextToken=' + encodeURIComponent(p.NextToken) : null;
        await sleep(600 * THROTTLE_SCALE);
      }
      if (next) throw new Error('لم تكتمل محتويات الشحنة');
      const unique = [...new Map(rows.map(row => [row.sku, row])).values()];
      const result = await store.ingest('shipment', unique, row => 'api|' + row.po + '|' + row.sku);
      added += result.added;
      updated += result.updated;
      await store.setNote('shipment-sync', checkpoint, JSON.stringify({
        at: new Date().toISOString(),
        status: sh.ShipmentStatus
      }));
      completed++;
      if (completed % 25 === 0) await say(account, 'shipments: تم حفظ ' + completed + ' من ' + shipments.size + ' شحنة');
    } catch (error) {
      failed++;
      await say(account, 'shipments: ' + sh.ShipmentId + ' — ' + error.message, false);
    }
  }
  if (failed) throw new Error('اكتملت ' + completed + ' شحنة وتعذر ' + failed + '؛ سيتم استكمالها لاحقًا');
  return 'shipments: ' + completed + ' شحنة مكتملة (' + added + ' سطر جديد، ' + updated + ' تحديث)';
}

// Amazon's own count of the units it holds for this account, per SKU.
async function syncAmazonStock(token, account) {
  const rows = [];
  let next = null;
  for (let page = 0; page < 60; page++) {
    const url = `/fba/inventory/v1/summaries?details=true&granularityType=Marketplace&granularityId=${MARKETPLACE}&marketplaceIds=${MARKETPLACE}` + (next ? '&nextToken=' + encodeURIComponent(next) : '');
    const body = await json(await spCall(token, 'GET', url), 'مخزون أمازون');
    if (!Array.isArray(body.payload?.inventorySummaries)) throw new Error('استجابة المخزون غير صالحة');
    for (const x of body.payload && body.payload.inventorySummaries || []) {
      const d = x.inventoryDetails || {},
        res = d.reservedQuantity || {},
        un = d.unfulfillableQuantity || {},
        re = d.researchingQuantity || {};
      rows.push({
        account,
        sku: x.sellerSku,
        fnsku: x.fnSku,
        asin: x.asin,
        name: x.productName || '',
        fulfillable: d.fulfillableQuantity || 0,
        pendingOrders: res.pendingCustomerOrderQuantity || 0,
        transfer: res.pendingTransshipmentQuantity || 0,
        processing: res.fcProcessingQuantity || 0,
        unfulfillable: un.totalUnfulfillableQuantity || 0,
        // Amazon's own unfulfillable breakdown (FBA Inventory API names).
        customerDamaged: un.customerDamagedQuantity || 0,
        warehouseDamaged: un.warehouseDamagedQuantity || 0,
        distributorDamaged: un.distributorDamagedQuantity || 0,
        carrierDamaged: un.carrierDamagedQuantity || 0,
        defective: un.defectiveQuantity || 0,
        expired: un.expiredQuantity || 0,
        researching: re.totalResearchingQuantity || 0,
        inbound: (d.inboundWorkingQuantity || 0) + (d.inboundShippedQuantity || 0) + (d.inboundReceivingQuantity || 0),
        inboundWorking: d.inboundWorkingQuantity || 0,
        inboundShipped: d.inboundShippedQuantity || 0,
        inboundReceiving: d.inboundReceivingQuantity || 0,
        at: new Date().toISOString()
      });
    }
    next = body.pagination && body.pagination.nextToken;
    if (!next) break;
    await sleep(600);
  }
  if (next) throw new Error('لم يكتمل سحب صفحات المخزون');
  await store.replaceKindFor('fbastock', account, rows);
  const units = rows.reduce((a, r) => a + r.fulfillable + r.transfer + r.processing + r.unfulfillable + r.researching, 0);
  const missing = (await store.derived()).amazonOnly.filter(x => x.account === account).length; // SKUs Amazon holds that the product sheet does not have
  return `stock: ${rows.length} منتج عند أمازون، ${units} قطعة` + (missing ? ` — ${missing} SKU عند أمازون مش موجودين في شيت المنتجات` : '');
}

// The price each SKU is listed at on Amazon (All Listings report).
async function syncListingPrices(token, account) {
  const text = await fetchReport(token, 'GET_MERCHANT_LISTINGS_ALL_DATA', new Date(Date.now() - 86400000).toISOString(), new Date().toISOString());
  if (!text) throw new Error('تقرير الأسعار رجع فاضي');
  const table = parseDelimited(text.replace(/^\uFEFF/, ''), '\t');
  const head = (table[0] || []).map(h => String(h).trim().toLowerCase());
  const iTitle = head.indexOf('item-name');
  const iSku = head.indexOf('seller-sku'),
    iPrice = head.indexOf('price'),
    iAsin = head.indexOf('asin1'),
    iStatus = head.indexOf('status');
  if (iSku < 0 || iPrice < 0) throw new Error('شكل تقرير الأسعار غير متوقع');
  const rows = table.slice(1).filter(r => r[iSku]).map(r => ({
    account,
    name: iTitle >= 0 ? r[iTitle] : '',
    sku: String(r[iSku]).trim(),
    asin: iAsin >= 0 ? r[iAsin] : '',
    price: r[iPrice],
    status: iStatus >= 0 ? r[iStatus] : ''
  }));
  if (!rows.length) throw new Error('تقرير الأسعار رجع فاضي');
  await store.replaceKindFor('listing', account, rows);
  return `prices: ${rows.filter(r => +r.price > 0).length} سعر من أمازون`;
}

// Inventory Ledger (detailed): every stock movement Amazon records. The first pull per account goes back 12 months.
// Inventory Ledger (detailed): every stock movement Amazon records, from COMPLETE_FROM on.
// Amazon allows only a few report requests, so the whole missing stretch is asked for in one request; only if Amazon
// will not make it does the pull fall back to month-sized pieces. Progress is kept after every piece, so a pull that is
// interrupted (quota, network) carries on from where it stopped at the next sync.
async function syncLedger(token, account, user) {
  const note = account + '|ledger-until';
  const until = (await store.getNotes('backfill')).get(note);
  const end = new Date(Date.now() - 5 * 60000);
  // after the first full pull, the last 3 days are asked for again: Amazon adds late movements to recent days
  const from = until ? new Date(Math.min(Date.parse(until), +end) - 3 * 86400000) : new Date(LEDGER_FROM + 'T00:00:00Z');
  let added = 0,
    unchanged = 0,
    updated = 0;
  const dates = [];
  const take = async text => {
    const parsed = parseReport(text);
    if (!parsed || parsed.kind !== 'ledger') throw new Error(`وصل تقرير الحركة لكن شكله غير متوقع (${text.slice(0, 80).replace(/\s+/g, ' ')})`);
    const res = await store.ingest('ledger', parsed.rows.map(row => ({
      ...row,
      account
    })), KEY.ledger);
    added += res.added;
    updated += res.updated;
    unchanged += res.unchanged;
    dates.push(...parsed.rows.map(r => logic.parseLedgerDate(r)).filter(Boolean));
  };
  let whole = null;
  try {
    whole = await fetchReport(token, 'GET_LEDGER_DETAIL_VIEW_DATA', from.toISOString(), end.toISOString());
  } catch (e) {
    if (/429|quota/i.test(e.message)) throw new Error('أمازون وصلت لحد طلبات التقارير، هيكمّل في المزامنة الجاية');
    whole = undefined;
  }
  if (whole !== undefined) {
    if (whole != null) await take(whole);
    await store.setNote('backfill', note, end.toISOString());
  } else {
    for (let a = from; a < end; a = new Date(+a + DAYS * 86400000)) {
      const b = new Date(Math.min(+a + DAYS * 86400000, +end));
      const text = await fetchReport(token, 'GET_LEDGER_DETAIL_VIEW_DATA', a.toISOString(), b.toISOString());
      if (text != null) await take(text);
      await store.setNote('backfill', note, b.toISOString());
    }
  }
  dates.sort();
  const period = dates.length ? dates[0] + ' → ' + dates[dates.length - 1] : '';
  await store.db.prepare('INSERT INTO uploads (at, user, kind, filename, added, updated, unchanged, period) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(new Date().toISOString(), user, 'ledger', `API ${account}`, added, updated, unchanged, period);
  return `ledger: ${added} حركة جديدة، ${unchanged} موجودة من قبل${period ? ' (' + period + ')' : ''}`;
}
async function status() {
  let accounts = [],
    problem = null;
  try {
    accounts = (await readAccounts()).map(a => ({
      name: a.name,
      ready: a.ready,
      hints: a.hints
    }));
  } catch (e) {
    problem = e.message;
  }
  const last = await store.db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1').get();
  const log = last ? (await store.db.prepare('SELECT at,account,text,ok FROM sync_logs WHERE run_id=? ORDER BY id').all(last.id)).map(l => ({
    ...l,
    ok: !!l.ok
  })) : state.log;
  return {
    ...state,
    startedAt: state.startedAt || last?.started_at,
    finishedAt: state.finishedAt || last?.finished_at,
    log,
    accounts,
    problem,
    keysFile: KEYS_FILE,
    sheet: {
      connected: await sheets.connected(),
      keyFile: sheets.KEY_FILE
    },
    historyFrom: COMPLETE_FROM,
    pollIntervalMs: require('../config').pollIntervalMs,
    historyJobs: await store.db.prepare('SELECT account,status,COUNT(*) count FROM amazon_reports GROUP BY account,status').all()
  };
}
async function recover() {
  await store.db.prepare("UPDATE sync_runs SET status='interrupted',finished_at=? WHERE status='running'").run(new Date().toISOString());
}
async function importSpan(token, account, kind, reportType, a, b, user) {
  const checkpoint = [account, kind, a, b].join('|');
  if ((await store.getNotes('history-v2')).has(checkpoint)) return;
  const text = await fetchReport(token, reportType, a, b);
  if (text !== null) {
    const parsed = parseReport(text);
    if (!parsed || parsed.kind !== kind) throw new Error('Unexpected ' + kind + ' report columns');
    const res = await store.ingest(kind, parsed.rows.map(row => ({
      ...row,
      account
    })), KEY[kind], KEEP_OLD[kind]);
    await store.db.prepare('INSERT INTO uploads(at,user,kind,filename,added,updated,unchanged,period) VALUES (?,?,?,?,?,?,?,?)').run(new Date().toISOString(), user, kind, 'API ' + account, res.added, res.updated, res.unchanged, a.slice(0, 10) + ' → ' + b.slice(0, 10));
    await say(account, kind + ': ' + res.added + ' جديد، ' + res.updated + ' تحديث (' + a.slice(0, 10) + ' → ' + b.slice(0, 10) + ')');
  } else await say(account, kind + ': Amazon returned CANCELLED / no report (' + a.slice(0, 10) + ' → ' + b.slice(0, 10) + ')');
  await store.setNote('history-v2', checkpoint, new Date().toISOString());
  await store.refreshSummaries();
}
async function history(token, account, kind, reportType, user) {
  const end = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  const start = new Date(COMPLETE_FROM + 'T00:00:00Z');
  if (kind !== 'orders') {
    try {
      await importSpan(token, account, kind, reportType, start.toISOString(), end.toISOString(), user);
      return;
    } catch (e) {
      if (!/FATAL/.test(e.message)) throw e;
    }
  }
  const spans = [];
  for (let a = start; a < end; a = new Date(+a + DAYS * 86400000)) spans.push([a.toISOString(), new Date(Math.min(+a + DAYS * 86400000, +end)).toISOString()]);
  // A small bounded batch keeps the report quota under control; each completed span is committed separately.
  for (let offset = 0; offset < spans.length; offset += 3) {
    const settled = await Promise.allSettled(spans.slice(offset, offset + 3).map(async ([a, b]) => await importSpan(token, account, kind, reportType, a, b, user)));
    const failure = settled.find(r => r.status === 'rejected');
    if (failure) throw failure.reason;
  }
}
async function syncAll(user = 'Amazon API', options = {}) {
  if (state.running) return await status();
  runWorkspaceId=options.workspaceId || require('../config').defaultWorkspaceId;
  Object.assign(state, {
    running: true,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    log: []
  });
  runId = Number((await store.db.prepare('INSERT INTO sync_runs(started_at,mode,status,workspace_id,account_filter) VALUES (?,?,?,?,?)').run(state.startedAt, 'full', 'running',options.workspaceId || require('../config').defaultWorkspaceId,options.accounts || null)).lastInsertRowid);
  try {
    if (!options.accountOnly && await sheets.connected(options.workspaceId)) {
      try {
        await say('', await sheets.syncProducts(options.workspaceId,{daily:true}));
      } catch (e) {
        await say('', 'Google: ' + e.message, false);
      }
    }
    const accounts = (await readAccounts()).filter(a => a.ready && (!options.accounts || options.accounts.includes(a.name)));
    await Promise.all(accounts.map(async acc => {
      const token = tokenFor(acc);
      try {
        await token();
      } catch (e) {
        await say(acc.name, e.message, false);
        return;
      }
      const task = async (label, fn) => {
        try {
          await say(acc.name, await fn());
          await freshness.record(acc.name,label,true);
        } catch (e) {
          await freshness.record(acc.name,label,false);
          await say(acc.name, label + ': ' + e.message, false);
        }
      };
      await task('stock', async () => await syncAmazonStock(token, acc.name));
      const shipmentsTask = task('shipments', async () => await syncShipments(token, acc.name));
      await task('prices', async () => await syncListingPrices(token, acc.name));
      await task('transactions', async () => await syncSettlements(token, acc.name, user));
      for (const [kind, type] of REPORTS) {
        try {
          await history(token, acc.name, kind, kind === 'orders' ? 'GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL' : type, user);
          await freshness.record(acc.name,kind,true);
        } catch (e) {
          await freshness.record(acc.name,kind,false);
          await say(acc.name, kind + ': ' + e.message, false);
        }
      }
      await task('ledger', async () => await syncLedger(token, acc.name, user));
      await shipmentsTask;
      await store.refreshSummaries();
    }));
    if (!accounts.length) await say('', 'لا توجد حسابات جاهزة للربط', false);
  } catch (e) {
    await say('', e.message, false);
  } finally {
    state.running = false;
    state.finishedAt = new Date().toISOString();
    const errors = (await store.db.prepare('SELECT COUNT(*) n FROM sync_logs WHERE run_id=? AND ok=0').get(runId)).n;
    await store.db.prepare('UPDATE sync_runs SET finished_at=?,status=? WHERE id=?').run(state.finishedAt, errors ? 'partial' : 'completed', runId);
    await store.refreshSummaries();
    await store.notify('', 'sync-complete', errors ? 'انتهت دورة السحب مع أخطاء تحتاج متابعة' : 'اكتملت دورة السحب', {
      errors
    },runWorkspaceId);
    await store.dailyBackup(true);
  }
  return await status();
}
async function syncRecent(user = 'Periodic polling', options = {}) {
  if (state.pollRunning){if(options.strict)throw new Error('Account sync is busy');return;}
  state.pollRunning = true;
  try {
    if(options.strict){const ready=(await readAccounts()).filter(a=>a.ready);if(!options.accounts?.length||options.accounts.some(name=>!ready.some(a=>a.name===name)))throw new Error('Event account credentials are not configured');}
    await Promise.all((await readAccounts()).filter(a => a.ready && (!options.accounts || options.accounts.includes(a.name))).map(async acc => {
      const token = tokenFor(acc);
      const errors = [];
      const attempt = async (kind, fn) => {
        try {
          await fn();
          await store.setNote('poll', acc.name + '|' + kind + '-success', new Date().toISOString());
          await freshness.record(acc.name,kind,true);
        } catch (e) {
          errors.push(kind + ': ' + e.message);
          await freshness.record(acc.name,kind,false);
          await store.notify(acc.name, 'sync-error', 'تعذّر تحديث ' + kind, {
            message: e.message
          });
        }
      };
      await attempt('stock', async () => await syncAmazonStock(token, acc.name));
      for (const [kind, type] of REPORTS) {
        const last = (await store.getNotes('poll')).get(acc.name + '|' + kind + '-success');
        if(kind==='orders'&&require('../config').directOrders&&last&&Date.now()-Date.parse(last)<86400000)continue;
        if (!options.strict && kind !== 'orders' && last && Date.now() - Date.parse(last) < 1800000) continue;
        await attempt(kind, async () => {
          const pending = await store.db.prepare("SELECT start_at,end_at FROM amazon_reports WHERE account=? AND report_type=? AND status IN ('IN_QUEUE','IN_PROGRESS') ORDER BY updated_at LIMIT 1").get(acc.name, type);
          const end = pending?.end_at || (options.strict?new Date().toISOString():new Date(Math.floor(Date.now() / 300000) * 300000 - 300000).toISOString());
          const previous = (await store.getNotes('poll')).get(acc.name + '|' + kind);
          const start = pending?.start_at || new Date(Date.parse(previous || end) - (previous ? 2 : 30) * 86400000).toISOString();
          const text = await fetchReport(token, type, start, end);
          if (text) {
            const parsed = parseReport(text);
            if (!parsed || parsed.kind !== kind) throw new Error('Unexpected ' + kind + ' report');
            await store.ingest(kind, parsed.rows.map(row => ({
              ...row,
              account: acc.name
            })), KEY[kind], KEEP_OLD[kind]);
          }
          await store.setNote('poll', acc.name + '|' + kind, end);
        });
      }
      const last = (await store.getNotes('poll')).get(acc.name + '|settlements-success');
      if (options.strict || !last || Date.now() - Date.parse(last) >= 1800000) await attempt('settlements', async () => await syncSettlements(token, acc.name, user));
      const priceAt = (await store.getNotes('poll')).get(acc.name + '|prices-success');
      if (!priceAt || Date.now() - Date.parse(priceAt) >= 3600000) await attempt('prices', async () => await syncListingPrices(token, acc.name));
      await store.freezeOrderCosts();
      await store.refreshSummaries();
      await store.setNote('poll', acc.name + '|error', errors.join(' | '));
      if (!errors.length) await store.setNote('poll', acc.name + '|success', new Date().toISOString());
      if(options.strict&&errors.length)throw new Error('تعذّر تحديث بيانات حدث Amazon؛ ستتم إعادة المحاولة');
    }));
  } finally {
    state.pollRunning = false;
  }
}
async function testConnection(name) {
  const acc = (await readAccounts()).find(a => a.name === name && a.ready);
  if (!acc) throw new Error('Missing credentials');
  const token = tokenFor(acc);
  await json(await spCall(token, 'GET', '/sellers/v1/marketplaceParticipations'), 'التحقق من الحساب');
}
const orderTokens=new Map();
async function ordersRequest(account,url){
 const signature=JSON.stringify([account.clientId,account.clientSecret,account.refreshToken]);
 if(orderTokens.get(account.name)?.signature!==signature)orderTokens.set(account.name,{signature,token:tokenFor(account)});
 const token=orderTokens.get(account.name).token;
 const send=async()=>fetch(API+url,{headers:{'x-amz-access-token':await token()},signal:AbortSignal.timeout(30000)});
 let response=await send();if(response.status===403){await token.renew();response=await send();}return response;
}
module.exports = { ordersRequest,
  recover,
  syncRecent,
  testConnection,
  COMPLETE_FROM,
  syncAll,
  status,
  ensureKeysFile,
  readAccounts,
  KEYS_FILE
};



