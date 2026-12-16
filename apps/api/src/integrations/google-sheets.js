// Product list from the "Amazon Data Base" Google Sheet (tab "Master sheet 1.0"), read with a Google service account.
// The sheet is the single source of truth for products: every sync replaces the program's product list with it.
// The service-account key lives outside the program folder and is never shown or logged.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('../repositories/data.repository');
const settings = require('../repositories/settings.repository');
const KEY_FILE = process.env.GOOGLE_KEY || path.join(store.dir, '..', 'google-key.json');
const SHEET_ID = process.env.PRODUCT_SHEET_ID || '1C4K3yhYSnem1gHkHjC1W9en_GeRCjH2EsmKwoqwna04'; // Amazon Data Base
const TAB = process.env.PRODUCT_SHEET_TAB || 'Master sheet 1.0';
const TOKEN_URL = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = process.env.GOOGLE_SHEETS_API || 'https://sheets.googleapis.com';

const productModel=require('@axel/domain/src/sheet-products');
const {applySnapshot}=require('../services/sheet-products');
async function connection(workspaceId=require('../config').defaultWorkspaceId) {
  const managed = await settings.get('google:'+workspaceId) || (workspaceId===require('../config').defaultWorkspaceId ? await settings.get('google') : null);
  if (managed) return managed;
  if(workspaceId!==require('../config').defaultWorkspaceId)return {enabled:false,key:null,sheetId:'',tab:TAB};
  let key = null;
  if (fs.existsSync(KEY_FILE)) {
    try {
      key = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8').replace(/^\uFEFF/, ''));
    } catch {}
  }
  return {
    enabled: !!key,
    key,
    sheetId: SHEET_ID,
    tab: TAB
  };
}
const connected = async workspaceId => {
  const c = await connection(workspaceId);
  return !!(c.enabled && c.key);
};
const b64 = v => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
async function accessToken(workspaceId,{allowDisabled=false}={}) {
  const {
    key,
    enabled
  } = await connection(workspaceId);
  if ((!enabled&&!allowDisabled) || !key) throw new Error('ربط Google Sheets غير مفعّل');
  if (!key.client_email || !key.private_key) throw new Error('ملف مفتاح جوجل ناقص (ليس ملف مفتاح حساب خدمة)');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64({
    alg: 'RS256',
    typ: 'JWT'
  }) + '.' + b64({
    iss: key.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600
  });
  const assertion = unsigned + '.' + crypto.createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url');
  const res = await fetch(TOKEN_URL, {
    signal: AbortSignal.timeout(30000),
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`تسجيل الدخول عند جوجل: ${res.status} ${body.error_description || body.error || ''}`);
  return {
    token: body.access_token,
    email: key.client_email
  };
}
async function readProducts(headerOnly = false,workspaceId,options={}) {
  const connectionConfig = await connection(workspaceId);
  const {
    token,
    email
  } = await accessToken(workspaceId,options);
  const res = await fetch(`${API}/v4/spreadsheets/${connectionConfig.sheetId}/values/${encodeURIComponent(`'${connectionConfig.tab.replace(/'/g, "''")}'!${headerOnly ? 'A1:AC1' : 'A:AC'}`)}?valueRenderOption=UNFORMATTED_VALUE`, {
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: 'Bearer ' + token
    }
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403 || res.status === 404) throw new Error(`لا أستطيع فتح الشيت. تأكد أنه مُشارَك مع ${email} (عرض فقط)`);
  if (!res.ok) throw new Error(`قراءة الشيت: ${res.status} ${body.error && body.error.message || ''}`);
  const rows = body.values || [];
  productModel.validate(rows);
  return rows;
}
// The owner's manual-expenses sheet (env MANUAL_EXPENSES_SHEET_ID, first tab, row 1 = headers). null when not set.
async function readManualExpenses(workspaceId) {
  const sheetId = String(process.env.MANUAL_EXPENSES_SHEET_ID || '').trim();
  if (!sheetId) return null;
  const { token, email } = await accessToken(workspaceId, { allowDisabled: true });
  const get = async url => {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { Authorization: 'Bearer ' + token } });
    const body = await res.json().catch(() => ({}));
    if (res.status === 403 || res.status === 404) throw new Error(`شيت المصاريف اليدوية: لا أستطيع فتحه. شاركه مع ${email} (عرض فقط)`);
    if (!res.ok) throw new Error(`شيت المصاريف اليدوية: ${res.status} ${body.error && body.error.message || ''}`);
    return body;
  };
  const meta = await get(`${API}/v4/spreadsheets/${sheetId}?fields=sheets.properties.title`);
  const tab = meta.sheets && meta.sheets[0] && meta.sheets[0].properties.title;
  if (!tab) throw new Error('شيت المصاريف اليدوية: لا يوجد تاب');
  const body = await get(`${API}/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A:Z`)}?valueRenderOption=UNFORMATTED_VALUE`);
  return body.values || [];
}
async function testConnection(workspaceId) {
  await readProducts(true,workspaceId,{allowDisabled:true});
  return 'تم التحقق من قراءة الشيت وتوافق الأعمدة';
}
async function syncProducts(workspaceId=require('../config').defaultWorkspaceId,options={}) {
 const config=await connection(workspaceId);if(!config.enabled||!config.key)throw Error('ربط Google Sheets غير مفعّل');
 const outcome=await require('../services/daily-sheets').run(workspaceId,async()=>{
  const values=await readProducts(false,workspaceId);
  return applySnapshot(workspaceId,{values,sheetId:config.sheetId,tab:config.tab,at:new Date().toISOString(),mode:'service-account'});
 },options);
 // Manual expenses are read on every sync, even when today's product read already ran; a failure there never
 // blocks the product costs, it is reported in the message.
 let manual='';
 try{const m=await require('../services/manual-expenses').syncManualExpenses(workspaceId);if(m)manual=' · المصاريف اليدوية من الشيت: '+m.lines+' سطر بإجمالي '+m.total.toFixed(2)+' ج.م';}
 catch(error){manual=' · '+error.message;}
 if(outcome.skipped)return 'قراءة اليوم تمت بالفعل أو توجد إعادة محاولة مجدولة'+manual;
 const result=outcome.result;return 'تم تحديث '+result.rows+' منتج وتكاليفه من الشيت حسب ASIN · تثبيت تكلفة '+result.costRefresh.initialized+' بند جديد (التكلفة المثبتة على الطلبات السابقة لا تتغير)'+(result.conflictingAsins?' · '+result.conflictingAsins+' ASIN بتكاليف متعارضة تحتاج مراجعة':'')+manual;
}
module.exports = {
  syncProducts,
  connected,
  connection,
  testConnection,
  readManualExpenses,
  KEY_FILE
};
