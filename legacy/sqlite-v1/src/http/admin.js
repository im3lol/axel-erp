const crypto = require('node:crypto');
module.exports = function adminRoutes({ store, spapi, sheets, owner, fail }) {
  const settings = require('../infrastructure/settings');
  const guard = req => { owner(req); if (spapi.status().running) throw fail(409, 'انتظر انتهاء المزامنة قبل تعديل إعدادات الربط'); };
  return {
    'GET /api/admin': req => {
      owner(req);
      const google = sheets.connection();
      const accounts = spapi.readAccounts();
      return {
        users: store.db.prepare('SELECT COUNT(*) total, SUM(active = 0) pending FROM users').get(),
        counts: store.db.prepare('SELECT kind, COUNT(*) count FROM rows GROUP BY kind').all(),
        amazon: ['Axel', 'Novena'].map(name => {
          const a = accounts.find(a => a.name === name) || {};
          return { name, ready: !!a.ready, hasClientId: !!a.clientId, hasClientSecret: !!a.clientSecret, hasRefreshToken: !!a.refreshToken };
        }),
        google: { enabled: google.enabled, configured: !!google.key, sheetId: google.sheetId, tab: google.tab, email: google.key?.client_email || '' },
        sync: spapi.status(),
      };
    },
    'POST /api/admin/amazon': (req, body) => {
      guard(req);
      if (!['Axel', 'Novena'].includes(body.name)) throw fail(400, 'اختر Axel أو Novena');
      const current = spapi.readAccounts().find(a => a.name === body.name) || {};
      const accounts = settings.get('amazon') || {};
      if (body.disconnect === true) accounts[body.name] = { name: body.name };
      else {
        const next = { name: body.name };
        for (const field of ['clientId', 'clientSecret', 'refreshToken']) {
          if (body[field] != null && typeof body[field] !== 'string') throw fail(400, 'قيمة غير صالحة');
          next[field] = (body[field] || '').trim() || current[field] || '';
          if (next[field].length > 10000) throw fail(400, 'قيمة طويلة جدًا');
        }
        if (!next.clientId || !next.clientSecret || !next.refreshToken) throw fail(400, 'أدخل Client ID وClient Secret وRefresh Token');
        accounts[body.name] = next;
      }
      settings.set('amazon', accounts);
      return { ok: true };
    },
    'POST /api/admin/amazon/test': async (req, body) => {
      owner(req);
      if (!['Axel', 'Novena'].includes(body.name)) throw fail(400, 'اختر الحساب');
      try { await spapi.testConnection(body.name); } catch { throw fail(400, 'فشل الاتصال بأمازون. راجع المفاتيح وصلاحيات التطبيق والاتصال بالإنترنت.'); }
      return { ok: true, message: 'تم التحقق من اتصال Amazon وصلاحية الوصول للحساب' };
    },
    'POST /api/admin/google': (req, body) => {
      guard(req);
      const current = sheets.connection();
      if (body.disconnect === true) { settings.set('google', { enabled: false, sheetId: current.sheetId, tab: current.tab }); return { ok: true }; }
      let key = current.key;
      if (body.serviceAccount) {
        try { key = typeof body.serviceAccount === 'string' ? JSON.parse(body.serviceAccount) : body.serviceAccount; } catch { throw fail(400, 'ملف حساب الخدمة ليس JSON صالحًا'); }
        if (!key || typeof key.client_email !== 'string' || typeof key.private_key !== 'string' || key.type !== 'service_account') throw fail(400, 'استخدم ملف JSON لحساب خدمة Google');
        try { if (crypto.createPrivateKey(key.private_key).asymmetricKeyType !== 'rsa') throw new Error(); } catch { throw fail(400, 'مفتاح حساب الخدمة غير صالح'); }
        key = { type: 'service_account', client_email: key.client_email, private_key: key.private_key };
      }
      const raw = String(body.sheetId || '').trim();
      const sheetId = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(raw)?.[1] || raw;
      const tab = String(body.tab || '').trim();
      if (!/^[A-Za-z0-9_-]{10,200}$/.test(sheetId) || !tab || tab.length > 100) throw fail(400, 'أدخل رابط الشيت أو معرّفه واسم التاب');
      if (!key) throw fail(400, 'ارفع ملف حساب الخدمة أولًا');
      settings.set('google', { enabled: true, sheetId, tab, key });
      return { ok: true };
    },
    'POST /api/admin/google/test': async req => {
      owner(req);
      try { return { ok: true, message: await sheets.testConnection() }; } catch { throw fail(400, 'فشل قراءة الشيت. راجع حساب الخدمة ومشاركة الشيت واسم التاب وترتيب الأعمدة.'); }
    },
    'POST /api/admin/backup': req => { owner(req); store.dailyBackup(true); return { ok: true }; },
  };
};
