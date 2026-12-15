async function adminPage() {
  const data = await api('GET', '/api/admin');
  const feedback = h('div', { 'aria-live': 'polite' });
  const action = (label, task, danger = false) => h('button', { type: 'button', class: danger ? 'danger' : '', onclick: async e => {
    const button = e.currentTarget;
    button.disabled = true;
    try { const result = await task(); feedback.replaceChildren(msg(result?.message || 'تم التنفيذ بنجاح', true)); }
    catch (err) { feedback.replaceChildren(msg(err.message)); }
    finally { button.disabled = false; }
  } }, label);
  const field = (label, input) => h('label', {}, label, input);
  const accountCard = account => {
    const fields = Object.fromEntries([
      ['clientId', 'Client ID', account.hasClientId],
      ['clientSecret', 'Client Secret', account.hasClientSecret],
      ['refreshToken', 'Refresh Token', account.hasRefreshToken],
    ].map(([key, label, saved]) => [key, { label, input: h('input', { type: 'password', dir: 'ltr', autocomplete: 'off', placeholder: saved ? 'محفوظ — اتركه فارغًا للاحتفاظ به' : label }) }]));
    const note = h('div', { 'aria-live': 'polite' });
    const save = h('button', { class: 'primary', type: 'submit' }, 'حفظ إعدادات ' + account.name);
    return h('section', { class: 'panel' }, h('h3', {}, 'Amazon · ' + account.name),
      h('p', {}, h('span', { class: 'tag' }, account.ready ? 'المفاتيح محفوظة — اختبر الاتصال للتأكد' : 'غير مربوط')),
      h('form', { class: 'form', onsubmit: async e => {
        e.preventDefault(); save.disabled = true;
        try {
          await api('POST', '/api/admin/amazon', { name: account.name, ...Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, f.input.value])) });
          for (const f of Object.values(fields)) { f.input.value = ''; f.input.placeholder = 'محفوظ — اتركه فارغًا للاحتفاظ به'; }
          note.replaceChildren(msg('تم حفظ المفاتيح. اضغط اختبار الاتصال للتحقق من الصلاحيات.', true));
        } catch (err) { note.replaceChildren(msg(err.message)); }
        finally { save.disabled = false; }
      } }, ...Object.values(fields).map(f => field(f.label, f.input)), save, note),
      h('div', { class: 'admin-actions' },
        action('اختبار اتصال ' + account.name, () => api('POST', '/api/admin/amazon/test', { name: account.name })),
        action('فصل ' + account.name, async () => { if (!confirm('فصل حساب ' + account.name + '؟ البيانات المستوردة ستظل محفوظة.')) return { message: 'تم إلغاء الفصل' }; await api('POST', '/api/admin/amazon', { name: account.name, disconnect: true }); route(); }, true)));
  };
  const sheetId = h('input', { value: data.google.sheetId, dir: 'ltr', required: true, placeholder: 'رابط Google Sheets أو المعرّف' });
  const tab = h('input', { value: data.google.tab, required: true });
  const serviceAccount = h('textarea', { rows: 4, dir: 'ltr', autocomplete: 'off', placeholder: data.google.configured ? 'حساب الخدمة محفوظ. اتركه فارغًا للاحتفاظ به، أو ارفع ملفًا جديدًا.' : 'ارفع ملف JSON لحساب الخدمة أو الصق محتواه هنا' });
  const googleNote = h('div', { 'aria-live': 'polite' });
  const file = h('input', { type: 'file', accept: '.json,application/json', onchange: async e => {
    const selected = e.target.files[0];
    if (!selected) return;
    if (selected.size > 100000) return googleNote.replaceChildren(msg('الملف أكبر من الحجم المتوقع لحساب خدمة'));
    serviceAccount.value = await selected.text();
    googleNote.replaceChildren(msg('تم تحميل الملف، اضغط حفظ الربط.', true));
  } });
  const googleSave = h('button', { type: 'submit', class: 'primary' }, 'حفظ ربط Google Sheets');
  const google = h('section', { class: 'panel' }, h('h3', {}, 'Google Sheets · شيت المنتجات'),
    h('p', {}, data.google.enabled ? 'الربط مفعّل؛ اختبر الاتصال للتحقق من صلاحيات القراءة.' : 'الربط غير مفعّل'),
    data.google.email && h('p', {}, 'شارك الشيت بصلاحية عرض مع: ', h('span', { class: 'ltr' }, data.google.email)),
    h('form', { class: 'form', onsubmit: async e => {
      e.preventDefault(); googleSave.disabled = true;
      try {
        await api('POST', '/api/admin/google', { sheetId: sheetId.value, tab: tab.value, serviceAccount: serviceAccount.value });
        serviceAccount.value = ''; file.value = '';
        googleNote.replaceChildren(msg('تم حفظ الربط. اختبر الاتصال قبل المزامنة.', true));
      } catch (err) { googleNote.replaceChildren(msg(err.message)); }
      finally { googleSave.disabled = false; }
    } }, field('رابط الشيت أو المعرّف', sheetId), field('اسم التاب', tab), field('ملف حساب الخدمة JSON', file), field('محتوى حساب الخدمة (اختياري عند رفع ملف)', serviceAccount), googleSave, googleNote),
    h('div', { class: 'admin-actions' }, action('اختبار قراءة الشيت', () => api('POST', '/api/admin/google/test', {})),
      action('فصل Google Sheets', async () => { if (!confirm('فصل شيت المنتجات؟ المنتجات الحالية ستظل محفوظة.')) return { message: 'تم إلغاء الفصل' }; await api('POST', '/api/admin/google', { disconnect: true }); route(); }, true)),
    h('p', { class: 'count' }, 'المزامنة تستبدل قائمة المنتجات ببيانات الشيت، مع فحص الأعمدة وحماية من الانخفاض المفاجئ في عدد المنتجات.'));
  return [h('h2', {}, 'لوحة الإدارة'), feedback,
    h('div', { class: 'admin-summary' },
      h('div', { class: 'panel' }, h('h3', {}, 'المستخدمون'), h('strong', {}, data.users.total), h('p', {}, 'حسابات غير مفعّلة: ' + (data.users.pending || 0))),
      h('div', { class: 'panel' }, h('h3', {}, 'سجلات المشروع'), h('strong', {}, data.counts.reduce((sum, row) => sum + row.count, 0)), h('p', {}, data.counts.map(row => `${KIND[row.kind] || row.kind}: ${row.count}`).join(' · ')))),
    h('section', { class: 'panel' }, h('h3', {}, 'تشغيل المشروع'),
      h('p', {}, data.sync.running ? 'المزامنة جارية حاليًا' : 'لا توجد مزامنة جارية'),
      h('div', { class: 'admin-actions' }, action('تحديث الحالة', async () => { await route(); }),
        action('مزامنة Amazon وGoogle الآن', async () => { const result = await api('POST', '/api/sync', {}); return { message: result.running ? 'بدأت المزامنة. تابع النتائج من صفحة رفع التقارير.' : 'راجع إعدادات الربط' }; }),
        action('نسخة احتياطية الآن', () => api('POST', '/api/admin/backup', {}))),
      h('a', { href: '#upload' }, 'متابعة سجل المزامنة والتقارير')),
    h('h2', {}, 'ربط الحسابات'), ...data.amazon.map(accountCard), google,
    ...await usersPage()];
}
