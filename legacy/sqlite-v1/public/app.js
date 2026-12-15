'use strict';
const root = document.getElementById('app');
let me = null;

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}
async function api(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && me) { me = null; boot(); }
  if (!res.ok) throw Object.assign(new Error(data.error || 'حدث خطأ'), { data });
  return data;
}
const money = n => n == null ? 'غير مكتمل' : (n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = n => (n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const today = () => new Date().toISOString().slice(0, 10);
const msg = (text, ok) => h('div', { class: 'msg ' + (ok ? 'ok' : 'err') }, text);

// A row of labelled inputs with one submit button. fields: [key, label, type, options]
function form(fields, submitLabel, onSubmit) {
  const inputs = {};
  const note = h('div', { class: 'wide' });
  const el = h('form', { class: 'form', onsubmit: async e => {
    e.preventDefault();
    const values = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.type === 'checkbox' ? i.checked : i.value]));
    try { const text = await onSubmit(values); note.replaceChildren(msg(text || 'تم الحفظ', true)); el.reset(); }
    catch (err) { note.replaceChildren(msg(err.message)); }
  } },
    fields.map(([key, label, type = 'text', options]) => {
      const input = type === 'select' ? h('select', {}, options.map(o => h('option', { value: o }, o)))
        : type === 'textarea' ? h('textarea', { placeholder: options || '' })
        // autocomplete off: these forms create records for other people, so the browser must not fill in the signed-in user's own login
        : h('input', { type, step: type === 'number' ? 'any' : null, value: type === 'date' ? today() : '', dir: type === 'text' ? 'auto' : null, autocomplete: type === 'password' ? 'new-password' : 'off' });
      inputs[key] = input;
      return h('label', { class: type === 'textarea' ? 'wide' : '' }, label, input);
    }),
    h('button', { class: 'primary' }, submitLabel), note);
  return el;
}

// ---------- pages ----------
const NAV = [
  ['dashboard', 'لوحة البيانات', 'dash'], ['goods', 'لوحة البضاعة'], ['inventory', 'المخزون'], ['ledger', 'حركة المخزون'], ['orders', 'الطلبات'], ['returns', 'المرتجعات'], ['refunds', 'الاستردادات'], ['claims', 'المطالبات'], ['losses', 'الخسائر'],
  ['reimbursements', 'التعويضات'], ['expenses', 'مصاريف أمازون'], ['shipments', 'الشحنات'], ['reorder', 'إعادة الطلب'], ['removals', 'أوامر الإزالة'],
  ['notifications', 'الإشعارات'], ['upload', 'رفع التقارير'], ['admin', 'لوحة الإدارة', 'owner'], ['users', 'المستخدمون', 'owner'], ['account', 'حسابي'],
];
const allowed = ([, , need]) => !need || (need === 'dash' && me.canDashboard) || (need === 'owner' && me.role === 'owner');
const KIND = { ledger: 'حركة المخزون', shipments: 'الشحنات', stock: 'مخزون أمازون', prices: 'أسعار البيع', orders: 'الطلبات', returns: 'المرتجعات', transactions: 'المعاملات', reimbursements: 'التعويضات', removals: 'أوامر الإزالة' };

// Sortable, searchable, paginated table with inline editing and CSV export.
async function tablePage(view, title, extra) {
  const data = await api('GET', '/api/view?name=' + view);
  const state = { q: '', sort: null, dir: 1, page: 0 };
  const PAGE = 100;
  const body = h('tbody'), foot = h('tfoot'), count = h('span', { class: 'count' }), pager = h('div', { class: 'pager' });
  const isNum = col => col.t === 'n' || col.t === 'm';
  const fmt = (col, v) => col.t === 'm' ? money(v) : col.t === 'n' ? qty(v) : v == null ? '' : String(v);

  const filtered = () => {
    const words = state.q.toLowerCase().split(/\s+/).filter(Boolean);
    let rows = words.length ? data.rows.filter(r => { const hay = data.cols.map(col => r[col.k]).join(' ').toLowerCase(); return words.every(w => hay.includes(w)); }) : data.rows.slice();
    if (state.sort) {
      const k = state.sort.k, n = isNum(state.sort);
      rows.sort((a, b) => (n ? (a[k] || 0) - (b[k] || 0) : String(a[k] ?? '').localeCompare(String(b[k] ?? ''))) * state.dir);
    }
    return rows;
  };

  const editCell = (td, row, col) => {
    if (td.querySelector('input,select')) return;
    const input = col.edit === 'account' ? h('select', {}, ['Axel', 'Novena'].map(o => h('option', { value: o, selected: o === row[col.k] }, o)))
      : h('input', { type: col.edit === 'n' ? 'number' : 'text', step: 'any', value: row[col.k] ?? '' });
    let done = false;
    const finish = async save => {
      if (done) return; done = true;
      const value = input.value;
      if (save && String(value) !== String(row[col.k] ?? '')) {
        try { await api('POST', '/api/edit', { view, id: row.id, field: col.k, value }); return route(); }
        catch (err) { alert(err.message); }
      }
      td.textContent = fmt(col, row[col.k]);
    };
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); if (e.key === 'Escape') finish(false); });
    td.replaceChildren(input); input.focus();
  };

  const draw = () => {
    const rows = filtered();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    state.page = Math.min(state.page, pages - 1);
    body.replaceChildren(...rows.slice(state.page * PAGE, (state.page + 1) * PAGE).map(row => h('tr', {},
      data.cols.map(col => {
        const v = row[col.k];
        const td = h('td', { class: (isNum(col) ? 'num' : 'ltr') + (col.edit ? ' edit' : '') + (isNum(col) && v < 0 ? ' neg' : ''), title: col.t === 's' && v ? String(v) : null },
          col.t === 'l' && v ? h('a', { href: /^https?:\/\//.test(v) ? v : '#', target: '_blank', rel: 'noopener noreferrer' }, 'فتح') : fmt(col, v));
        if (col.edit) td.addEventListener('click', () => editCell(td, row, col));
        return td;
      }),
      data.canDelete && h('td', {}, h('button', { class: 'danger', onclick: async () => { if (confirm('حذف هذا الصف؟')) { await api('POST', `/api/${view}/delete`, { id: row.id }); route(); } } }, 'حذف')))));
    foot.replaceChildren(h('tr', {}, data.cols.map((col, i) => h('td', { class: isNum(col) ? 'num' : '' }, isNum(col) && !/cost$|price$|unit/i.test(col.k) ? fmt(col, rows.reduce((a, r) => a + (r[col.k] || 0), 0)) : i === 0 ? 'الإجمالي' : ''))));
    count.textContent = `${rows.length.toLocaleString('en-US')} صف`;
    pager.replaceChildren(
      h('button', { disabled: state.page === 0, onclick: () => { state.page--; draw(); } }, 'السابق'),
      h('span', {}, `صفحة ${state.page + 1} من ${pages}`),
      h('button', { disabled: state.page >= pages - 1, onclick: () => { state.page++; draw(); } }, 'التالي'));
    pager.hidden = pages === 1;
  };

  const exportCsv = () => {
    const esc = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = [data.cols.map(col => esc(col.label)).join(','), ...filtered().map(r => data.cols.map(col => esc(r[col.k])).join(','))].join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' })), download: `${view}-${today()}.csv` });
    a.click(); URL.revokeObjectURL(a.href);
  };

  const head = h('tr', {}, data.cols.map(col => h('th', { class: isNum(col) ? 'num' : '', onclick: () => {
    if (state.sort === col) state.dir = -state.dir; else { state.sort = col; state.dir = isNum(col) || col.t === 'd' ? -1 : 1; }
    for (const th of head.children) th.querySelector('.arrow')?.remove();
    head.children[data.cols.indexOf(col)].append(h('span', { class: 'arrow' }, state.dir > 0 ? ' ▲' : ' ▼'));
    draw();
  } }, col.label)), data.canDelete && h('th'));

  draw();
  return [
    h('h2', {}, title), extra,
    h('div', { class: 'bar' },
      h('input', { type: 'search', class: 'grow', placeholder: 'بحث في كل الأعمدة…', oninput: e => { state.q = e.target.value; state.page = 0; draw(); } }),
      count, h('button', { onclick: exportCsv }, 'تصدير CSV')),
    h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, head), body, foot)), pager,
  ];
}

const LABELS = {
  'Gross Sales': 'إجمالي المبيعات', 'Return Sales Deduction': 'خصم الاستردادات والمرتجعات', 'Reimbursement Sales': 'مبيعات التعويضات', 'Net Sales': 'صافي المبيعات',
  'Orders Product Cost': 'تكلفة منتجات الطلبات', 'Reimbursement Product Cost': 'تكلفة منتجات التعويضات', 'Sellable Returned Cost': 'تكلفة المرتجع الصالح', 'Loss Returned Cost': 'تكلفة المرتجع الخاسر',
  'Net Product Cost': 'صافي تكلفة المنتجات', 'Gross Profit Before Expenses': 'مجمل الربح قبل المصاريف', 'Amazon Fees': 'رسوم أمازون', 'Ads': 'الإعلانات', 'Storage Fees': 'رسوم التخزين',
  'Subscription': 'الاشتراك', 'Losses': 'الخسائر', 'Total Expenses': 'إجمالي المصاريف', 'Net Profit': 'صافي الربح',
  'Amazon Charges': 'كل خصومات أمازون (رسوم + إعلانات + تخزين + اشتراك)', 'Net Sales After Amazon Charges': 'صافي المبيعات بعد خصومات أمازون',
  'Units Sold': 'الوحدات المباعة', 'Returned Qty': 'كمية المرتجعات', 'Loss Qty': 'كمية الخسائر', 'Current Stock Qty': 'المخزون الحالي (كمية)', 'Current Stock Cost Value': 'قيمة المخزون بالتكلفة',
  'Expected Stock Sales Value': 'قيمة المخزون بسعر البيع', 'Shipment Sent Qty': 'كمية الشحنات المرسلة', 'Shipment Sent Cost': 'تكلفة الشحنات المرسلة',
};
const SECTIONS = { 'Gross Sales': 'المبيعات', 'Orders Product Cost': 'تكلفة المنتجات', 'Amazon Fees': 'المصاريف', 'Amazon Charges': 'للإقرار الضريبي', 'Units Sold': 'المخزون والحركة' };
const KEY_ROWS = new Set(['Net Sales After Amazon Charges', 'Net Sales','Net Product Cost', 'Gross Profit Before Expenses', 'Total Expenses']);
const COUNTS = new Set(['Units Sold', 'Returned Qty', 'Loss Qty', 'Current Stock Qty', 'Shipment Sent Qty']);

const GOODS = {
  title: 'لوحة البضاعة', url: '/api/goods', final: 'Stock Cost Value',
  labels: {
    'Units Sold': 'قطع اتباعت', 'Cost of Units Sold': 'تكلفة القطع المباعة', 'Units Returned': 'قطع رجعت', 'Sellable Units Returned': 'منها صالح', 'Cost of Sellable Returns': 'تكلفة المرتجع الصالح',
    'Units Sent to Amazon': 'قطع اتبعتت لأمازون', 'Cost of Units Sent': 'تكلفة القطع المبعوتة', 'Units Received by Amazon': 'أمازون استلمت منها', 'Units Missing from Shipments': 'ناقص في شحنات مقفولة', 'Value Missing from Shipments': 'قيمة الناقص',
    'Ledger Received': 'استلام في المخازن', 'Ledger Shipped to Customers': 'اتشحن لعملاء', 'Ledger Customer Returns': 'رجع من عملاء', 'Ledger Damaged or Lost': 'اتلف أو اتفقد', 'Ledger Found': 'اتلقى', 'Ledger Removed': 'اتسحب (Removal)',
    'Stock Now': 'المخزون دلوقتي (قطعة)', 'Stock Cost Value': 'قيمة المخزون بالتكلفة', 'Stock Sales Value': 'قيمة المخزون بسعر البيع', 'Unsellable Units Now': 'منها تالف', 'Units on the Way to Amazon': 'في الطريق لأمازون',
  },
  sections: { 'Units Sold': 'المبيعات في الفترة', 'Units Sent to Amazon': 'الشحن لأمازون في الفترة', 'Ledger Received': 'حركة المخزون عند أمازون في الفترة (Ledger)', 'Stock Now': 'المخزون دلوقتي (من أمازون، مش مرتبط بالفترة)' },
  keyRows: new Set(['Cost of Units Sold', 'Cost of Units Sent', 'Stock Now']),
  counts: new Set(['Units Sold', 'Units Returned', 'Sellable Units Returned', 'Units Sent to Amazon', 'Units Received by Amazon', 'Units Missing from Shipments', 'Ledger Received', 'Ledger Shipped to Customers', 'Ledger Customer Returns', 'Ledger Damaged or Lost', 'Ledger Found', 'Ledger Removed', 'Stock Now', 'Unsellable Units Now', 'Units on the Way to Amazon']),
};
const PROFIT = { chart: true, title: 'لوحة البيانات', url: '/api/dashboard', final: 'Net Profit', labels: LABELS, sections: SECTIONS, keyRows: KEY_ROWS, counts: COUNTS };

// ---------- Monthly net sales: one bar per month for the last 12 months ----------
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthName = m => MONTHS_AR[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const compact = n => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const pct = (a, b) => b ? (a - b) / Math.abs(b) * 100 : null;
const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); el.append(...kids); return el; };

function monthlyChart() {
  const card = h('div', { class: 'panel chart-card' });
  const who = h('select', { onchange: () => draw() }, [['total', 'الإجمالي'], ['Axel', 'Axel'], ['Novena', 'Novena']].map(([v, l]) => h('option', { value: v }, l)));
  const body = h('div');
  card.append(h('h3', {}, h('span', {}, 'صافي المبيعات شهرياً'), who), body);
  const draw = async () => {
    body.replaceChildren(h('p', { class: 'count' }, 'جارٍ التحميل…'));
    let data;
    try { data = await api('GET', '/api/monthly?account=' + who.value); } catch (err) { return body.replaceChildren(msg(err.message)); }
    const pts = data.months;
    if (!pts.length) return body.replaceChildren(h('p', { class: 'count' }, 'لا توجد بيانات شهور كاملة بعد'));
    // headline: this month so far vs the same days of last month, and the last full month vs the one before
    const sf = data.soFar, ch = pct(sf.net, sf.prevNet);
    const full = pts.filter(p => !p.partial), a = full[full.length - 1], b = full[full.length - 2];
    const ch2 = a && b ? pct(a.net, b.net) : null;
    const delta = v => v == null ? '' : h('span', { class: 'delta ' + (v >= 0 ? 'up' : 'down') }, (v >= 0 ? '▲ ' : '▼ ') + Math.abs(v).toFixed(1) + '%');
    const stats = h('div', { class: 'chart-stats' },
      h('div', {}, h('div', { class: 'count' }, `${monthName(sf.from.slice(0, 7))} حتى يوم ${+sf.to.slice(8, 10)}`), h('div', { class: 'big' }, money(sf.net), ' ', delta(ch)),
        h('div', { class: 'count' }, `مقابل ${money(sf.prevNet)} في نفس الأيام من ${MONTHS_AR[+sf.prevFrom.slice(5, 7) - 1]}`)),
      a && b && h('div', {}, h('div', { class: 'count' }, 'آخر شهر كامل: ' + monthName(a.month)), h('div', { class: 'big' }, money(a.net), ' ', delta(ch2)),
        h('div', { class: 'count' }, `مقابل ${money(b.net)} في ${MONTHS_AR[+b.month.slice(5, 7) - 1]}`)));
    body.replaceChildren(stats, plot(pts), h('p', { class: 'count note' }, `الشهور بتبدأ من أول شهر بياناته كاملة (${monthName(pts[0].month)}). العمود المخطط هو الشهر الحالي، لسه ماخلصش.`), tableView(pts));
  };
  draw();
  return card;
}

function plot(pts) {
  const W = 900, H = 280, m = { l: 64, r: 16, t: 28, b: 36 }, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const top = Math.max(...pts.map(p => p.net), 0), bottom = Math.min(...pts.map(p => p.net), 0);
  // round the axis to a clean step (1, 2 or 5 × a power of ten), 4 or 5 gridlines
  const raw = (top - bottom) / 4 || 1, pow = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * pow).find(v => v >= raw);
  const hi = Math.ceil(top / step) * step, lo = Math.floor(bottom / step) * step;
  const y = v => m.t + ih - (v - lo) / (hi - lo || 1) * ih;
  const band = iw / pts.length, bw = Math.min(64, band * 0.62);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'صافي المبيعات لكل شهر' });
  const defs = s('defs', {}, s('pattern', { id: 'partial', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, s('rect', { width: 6, height: 6, class: 'hatch-bg' }), s('line', { x1: 0, y1: 0, x2: 0, y2: 6, class: 'hatch' })));
  svg.append(defs);
  for (let v = lo; v <= hi + step / 2; v += step) {                                   // recessive grid + y labels
    svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }), s('text', { x: m.l - 8, y: y(v) + 4, class: 'tick', 'text-anchor': 'end' }, compact(v)));
  }
  const tip = h('div', { class: 'chart-tip', hidden: true });
  const wrap = h('div', { class: 'chart-wrap' }, svg, tip);
  pts.forEach((p, i) => {
    const cx = m.l + band * i + band / 2, x0 = cx - bw / 2, y0 = y(Math.max(p.net, 0)), y1 = y(Math.min(p.net, 0)), r = Math.min(4, (y1 - y0) / 2);
    // 4px rounded end on the data side, square on the baseline
    const d = p.net >= 0
      ? `M${x0},${y1} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${y1} Z`
      : `M${x0},${y0} V${y1 - r} Q${x0},${y1} ${x0 + r},${y1} H${x0 + bw - r} Q${x0 + bw},${y1} ${x0 + bw},${y1 - r} V${y0} Z`;
    const prev = pts[i - 1], change = prev ? pct(p.net, prev.net) : null;
    const g = s('g', { class: 'bar-g' + (p.partial ? ' partial' : ''), tabindex: 0, 'aria-label': `${monthName(p.month)}: ${money(p.net)}` },
      s('path', { d, class: 'bar' }),
      s('rect', { x: m.l + band * i, y: m.t, width: band, height: ih, class: 'hit' }),           // hit area larger than the bar
      s('text', { x: cx, y: H - m.b + 18, class: 'tick', 'text-anchor': 'middle' }, MONTHS_AR[+p.month.slice(5, 7) - 1]));
    // direct labels only on the last two bars (this month and last month)
    if (i >= pts.length - 2) g.append(s('text', { x: cx, y: (p.net >= 0 ? y0 : y1) - 8, class: 'val', 'text-anchor': 'middle' }, compact(p.net)));
    const show = () => {
      tip.replaceChildren(h('b', {}, monthName(p.month) + (p.partial ? ' (لسه ماخلصش)' : '')), h('div', {}, money(p.net)),
        change != null && h('div', { class: 'delta ' + (change >= 0 ? 'up' : 'down') }, `${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}% عن ${MONTHS_AR[+prev.month.slice(5, 7) - 1]}`));
      tip.hidden = false;
      const box = wrap.getBoundingClientRect(), sv = svg.getBoundingClientRect(), k = sv.width / W;
      tip.style.left = Math.min(Math.max(cx * k - tip.offsetWidth / 2, 0), box.width - tip.offsetWidth) + 'px';
      tip.style.top = Math.max((p.net >= 0 ? y0 : y1) * k - tip.offsetHeight - 10, 0) + 'px';
      g.classList.add('on');
    };
    const hide = () => { tip.hidden = true; g.classList.remove('on'); };
    g.addEventListener('mouseenter', show); g.addEventListener('mouseleave', hide); g.addEventListener('focus', show); g.addEventListener('blur', hide);
    svg.append(g);
  });
  return wrap;
}

// the same numbers as a table, for reading exact values
const tableView = pts => h('details', { class: 'chart-table' }, h('summary', {}, 'عرض الأرقام كجدول'),
  h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'الشهر'), h('th', { class: 'num' }, 'صافي المبيعات'), h('th', { class: 'num' }, 'التغيير'))),
    h('tbody', {}, pts.map((p, i) => { const c = i ? pct(p.net, pts[i - 1].net) : null; return h('tr', {}, h('td', {}, monthName(p.month) + (p.partial ? ' (لسه ماخلصش)' : '')), h('td', { class: 'num' }, money(p.net)), h('td', { class: 'num ' + (c == null ? '' : c >= 0 ? 'pos' : 'neg') }, c == null ? '' : (c >= 0 ? '+' : '') + c.toFixed(1) + '%')); }))));

function dashTable(P, rows) {
  const hasOther = rows.some(r => Math.abs(r.unclassified) > 0.005);
  return h('table', { class: 'dash' },
    h('thead', {}, h('tr', {}, h('th', {}, 'البند'), ['الإجمالي', 'Axel', 'Novena', hasOther && 'غير مصنف'].filter(Boolean).map(x => h('th', { class: 'num' }, x)))),
    h('tbody', {}, rows.flatMap(r => {
      const f = P.counts.has(r.metric) ? qty : money;
      const cls = r.metric === P.final ? 'final' : P.keyRows.has(r.metric) ? 'key' : '';
      const cell = v => h('td', { class: 'num' + (v < -0.005 ? ' neg' : r.metric === 'Net Profit' && v > 0 ? ' pos' : '') }, f(v));
      return [
        P.sections[r.metric] && h('tr', { class: 'section' }, h('td', { colSpan: hasOther ? 5 : 4 }, P.sections[r.metric])),
        h('tr', { class: cls }, h('td', {}, P.labels[r.metric] || r.metric), cell(r.total), cell(r.axel), cell(r.novena), hasOther && cell(r.unclassified)),
      ];
    })));
}

// ---------- Printable report: everything on the data dashboard for one period, saved as PDF from the print window ----------
async function reportPage() {
  const saved = JSON.parse(sessionStorage.getItem('range') || 'null');
  const from = saved?.from || today().slice(0, 8) + '01', to = saved?.to || today();
  const q = `?from=${from}&to=${to}`;
  const [profit, goods, ...monthly] = await Promise.all([api('GET', '/api/dashboard' + q), api('GET', '/api/goods' + q),
    ...['total', 'Axel', 'Novena'].map(a => api('GET', '/api/monthly?account=' + a))]);
  // months that fall inside the period, with each account's net sales beside the total
  const inRange = m => m >= from.slice(0, 7) && m <= to.slice(0, 7);
  const pts = monthly[0].months.filter(p => inRange(p.month));
  const byAcc = monthly.map(d => Object.fromEntries(d.months.map(p => [p.month, p.net])));
  const net = r => profit.rows.find(x => x.metric === r) || { total: 0, axel: 0, novena: 0 };
  const kpi = (label, r, f = money) => h('div', { class: 'kpi' }, h('div', { class: 'count' }, label), h('div', { class: 'big' + (r.total < -0.005 ? ' neg' : '') }, f(r.total)),
    h('div', { class: 'count' }, `Axel ${f(r.axel)} · Novena ${f(r.novena)}`));
  const fmt = d => d.split('-').reverse().join('/');
  const back = () => { location.hash = 'dashboard'; };
  return h('div', { class: 'report' },
    h('div', { class: 'bar no-print' }, h('button', { class: 'primary', onclick: () => window.print() }, 'طباعة / حفظ PDF'), h('button', { onclick: back }, 'رجوع للوحة البيانات'),
      h('span', { class: 'count' }, 'من نافذة الطباعة اختار «Save as PDF» أو «Microsoft Print to PDF».')),
    h('header', { class: 'report-head' },
      h('div', {}, h('h1', {}, 'تقرير لوحة البيانات'), h('div', { class: 'count' }, 'حسابات أمازون مصر: Axel و Novena')),
      h('div', { class: 'report-meta' }, h('div', {}, h('b', {}, 'الفترة: '), `من ${fmt(from)} إلى ${fmt(to)}`),
        h('div', { class: 'count' }, `تاريخ الإصدار: ${fmt(today())} · بواسطة ${me.name}`))),
    h('div', { class: 'kpis' }, kpi('صافي المبيعات', net('Net Sales')), kpi('بعد خصومات أمازون', net('Net Sales After Amazon Charges')), kpi('إجمالي المصاريف', net('Total Expenses')), kpi('صافي الربح', net('Net Profit')), kpi('الوحدات المباعة', net('Units Sold'), qty)),
    pts.length > 0 && h('section', { class: 'panel chart-card' }, h('h3', {}, h('span', {}, 'صافي المبيعات شهرياً')),
      pts.length > 1 && plot(pts),
      h('table', { class: 'chart-table dash' }, h('thead', {}, h('tr', {}, ['الشهر', 'الإجمالي', 'Axel', 'Novena'].map((x, i) => h('th', { class: i ? 'num' : '' }, x)))),
        h('tbody', {}, pts.map(p => h('tr', {}, h('td', {}, monthName(p.month) + (p.partial ? ' (لسه ماخلصش)' : '')),
          byAcc.map(m => h('td', { class: 'num' + ((m[p.month] || 0) < -0.005 ? ' neg' : '') }, money(m[p.month]))))))),
      h('p', { class: 'count note' }, 'الشهر كامل حتى لو الفترة بتبدأ أو بتخلص في نصه؛ أرقام الفترة بالظبط في الجدول اللي تحت.')),
    h('section', { class: 'panel' }, h('h3', {}, 'الأرباح والمصاريف'), dashTable(PROFIT, profit.rows)),
    h('section', { class: 'panel' }, h('h3', {}, 'البضاعة'), dashTable(GOODS, goods.rows)),
    h('p', { class: 'count report-foot' }, 'المخزون الحالي من أمازون مباشرة وقت الإصدار، مش مرتبط بالفترة.'));
}

async function dashboardPage(P = PROFIT) {
  const saved = JSON.parse(sessionStorage.getItem('range') || 'null');
  const now = new Date();
  const from = h('input', { type: 'date', value: saved?.from || today().slice(0, 8) + '01' }), to = h('input', { type: 'date', value: saved?.to || today() });
  const out = h('div');
  const load = async () => {
    sessionStorage.setItem('range', JSON.stringify({ from: from.value, to: to.value }));
    try {
      const data = await api('GET', `${P.url}?from=${from.value}&to=${to.value}`);
      const status=await api('GET','/api/data-status');
      out.replaceChildren(status.running ? msg('السحب التاريخي ما زال جاريًا؛ الأرقام تتحدّث مع اكتمال التقارير.') : h('span',{}), status.accounts.some(a=>a.missingCosts>0) ? msg('تكلفة بعض المنتجات غير معروفة. أكمل شيت المنتجات؛ القيم المعتمدة عليها ظاهرة كغير مكتملة.') : h('span',{}),data.fees && Object.values(data.fees).some(f=>!f.complete) ? msg('تقارير التسوية لا تغطي الفترة المختارة بالكامل. صافي الربح غير مكتمل؛ ارفع تقارير المعاملات أو التسويات المؤرشفة للفترات الناقصة.') : h('span',{}),h('div', { class: 'scroll' }, dashTable(P, data.rows)));
    } catch (err) { out.replaceChildren(msg(err.message)); }
  };
  const preset = (label, f, t) => h('button', { onclick: () => { from.value = f; to.value = t; load(); } }, label);
  const d = x => x.toISOString().slice(0, 10);
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  from.onchange = to.onchange = load;
  load();
  return [h('div', { class: 'page-head' }, h('h2', {}, P.title),
      P.chart && h('button', { class: 'primary', onclick: () => { location.hash = 'report'; } }, 'تقرير PDF للفترة')),
    P.chart && monthlyChart(),
    h('div', { class: 'bar' }, 'من', from, 'إلى', to,
      preset('هذا الشهر', d(new Date(Date.UTC(y, m, 1))), today()),
      preset('الشهر الماضي', d(new Date(Date.UTC(y, m - 1, 1))), d(new Date(Date.UTC(y, m, 0)))),
      preset('آخر 7 أيام', d(new Date(Date.now() - 6 * 864e5)), today()),
      preset('هذه السنة', `${y}-01-01`, today())),
    out];
}

async function uploadPage() {
  const selectedAccount=h('select',{required:true},h('option',{value:''},'اختر الحساب صاحب التقرير'),...['Axel','Novena'].map(a=>h('option',{value:a},a)));
  const results = h('div');
  const history = h('div');
  const showHistory = async () => {
    const { rows } = await api('GET', '/api/uploads');
    history.replaceChildren(h('h3', {}, 'آخر الملفات المرفوعة'), h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['الوقت', 'المستخدم', 'النوع', 'الملف', 'الفترة في الملف', 'جديد', 'تغيّر', 'بدون تغيير'].map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map(r => h('tr', {}, h('td', { class: 'ltr' }, r.at.replace('T', ' ').slice(0, 16)), h('td', {}, r.user), h('td', {}, KIND[r.kind] || r.kind), h('td', { class: 'ltr' }, r.filename), h('td', { class: 'ltr' }, r.period || ''), h('td', { class: 'num' }, r.added), h('td', { class: 'num' }, r.updated), h('td', { class: 'num' }, r.unchanged)))))));
  };
  const send = async files => {
    if(!selectedAccount.value){results.replaceChildren(msg('اختر الحساب قبل رفع التقرير'));return;}
    for (const file of files) {
      const line = h('div', { class: 'msg ok' }, `${file.name}: جارٍ الرفع…`);
      results.prepend(line);
      try {
        const r = await api('POST', '/api/upload', { account:selectedAccount.value, filename: file.name, text: await file.text() });
        line.textContent = `${file.name} — تقرير ${KIND[r.kind]}، الفترة ${r.period}: ${r.added} صف جديد، ${r.updated} تغيّرت بياناته، ${r.unchanged} موجود من قبل بدون تغيير`;
      } catch (err) { line.className = 'msg err'; line.textContent = `${file.name}: ${err.message}`; }
    }
    showHistory();
  };
  const input = h('input', { type: 'file', multiple: true, accept: '.txt,.csv,.tsv', hidden: true, onchange: e => send([...e.target.files]) });
  const drop = h('div', { class: 'drop',
    ondragover: e => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: e => { e.preventDefault(); drop.classList.remove('over'); send([...e.dataTransfer.files]); } },
    h('p', {}, 'اسحب ملفات تقارير أمازون هنا كما نزّلتها (txt أو csv)'), h('button', { class: 'primary', onclick: () => input.click() }, 'اختر الملفات'), input);
  showHistory();

  // Amazon API sync panel: who is connected, a manual trigger, and the result of the last run
  const sync = h('div', { class: 'panel' });
  const drawSync = async () => {
    const s = await api('GET', '/api/sync');
    const ready = s.accounts.filter(a => a.ready);
    sync.replaceChildren(h('h3', {}, 'المزامنة التلقائية مع أمازون'),
      h('p', {}, h('span', { class: 'tag' }, s.sheet.connected ? 'شيت المنتجات: متصل' : 'شيت المنتجات: غير متصل'), ' ', !s.sheet.connected && h('span', { class: 'count' }, 'يمكن للمالك إدارة الربط من لوحة الإدارة. ', '')),
      s.problem ? msg(s.problem) : h('p', {}, s.accounts.map(a => h('span', { class: 'tag' }, `${a.name}: ${a.ready ? 'متصل' : 'لا توجد مفاتيح'}`, ' ')), ' '),
      h('p', { class: 'count' }, ready.length ? 'البرنامج يسحب آخر 30 يوماً من الطلبات والمرتجعات والتعويضات وأوامر الإزالة، وكل تقارير التسوية الجديدة، عند التشغيل ثم كل 6 ساعات.' : 'يمكن للمالك إضافة مفاتيح الحسابات واختبار الاتصال من لوحة الإدارة. ', !ready.length && me.role === 'owner' && h('a', { href: '#admin' }, 'فتح لوحة الإدارة')),
      ...s.accounts.flatMap(a => (a.hints || []).map(t => msg(`${a.name}: ${t}`))),
      h('button', { class: 'primary', disabled: s.running || !ready.length, onclick: async () => { await api('POST', '/api/sync'); drawSync(); } }, s.running ? 'جارٍ السحب من أمازون…' : 'مزامنة الآن'),
      ...s.log.map(l => h('div', { class: 'msg ' + (l.ok ? 'ok' : 'err') }, `${l.account ? l.account + ' — ' : ''}${KIND[l.text.split(':')[0]] ? l.text.replace(/^\w+/, KIND[l.text.split(':')[0]]) : l.text}`)));
    if (s.running) setTimeout(() => sync.isConnected && drawSync(), 5000);
    else if (s.finishedAt && sync.dataset.seen !== s.finishedAt) { sync.dataset.seen = s.finishedAt; showHistory(); }
  };
  drawSync();

  const cover=h('div',{class:'panel'});
  api('GET','/api/data-status').then(status=>cover.replaceChildren(h('h3',{},'حالة البيانات لكل حساب'),
    h('p',{},status.running?'السحب التاريخي قيد التنفيذ؛ يتم حفظ كل جزء فور اكتماله.':'راجع آخر نتائج المزامنة والإشعارات.'),
    ...status.accounts.map(a=>h('div',{},h('h4',{},a.account),h('p',{},a.counts.map(r=>(KIND[r.kind]||r.kind)+': '+r.count).join(' · ')),
      h('p',{},'مهام التقارير: '+a.jobs.map(r=>r.status+': '+r.count).join(' · ')),
      a.missingCosts>0 && msg(a.missingCosts+' طلب بدون تكلفة معروفة؛ أرقام الأرباح غير مكتملة.'))),
    status.unresolved>0 && msg(status.unresolved+' سجل يحتاج تحديد الحساب المصدر.'))).catch(err=>cover.replaceChildren(msg(err.message)));

  return [h('h2', {}, 'رفع التقارير'), sync, cover,
    h('div', { class: 'panel' }, h('p', {}, 'البرنامج يتعرف على نوع التقرير تلقائياً: الطلبات، المرتجعات، المعاملات (Date Range أو تقرير التسوية Settlement V2)، التعويضات، أوامر الإزالة. رفع نفس الفترة أكثر من مرة لا يكرر الصفوف، والطلب الذي تغيّرت حالته يتحدّث.'), h('label',{},'حساب التقرير',selectedAccount), drop),
    results, history];
}

async function usersPage() {
  const { rows } = await api('GET', '/api/users');
  const update = async body => { try { await api('POST', '/api/users/update', body); route(); } catch (err) { alert(err.message); } };
  return [h('h2', {}, 'المستخدمون'),
    h('div', { class: 'panel' }, h('h3', {}, 'إضافة مستخدم'), form(
      [['username', 'اسم المستخدم أو البريد الإلكتروني'], ['name', 'الاسم'], ['password', 'كلمة مرور مؤقتة (12 حرف+ ورمز)', 'password'], ['canDashboard', 'صلاحية لوحة الأرباح', 'checkbox']],
      'إضافة', async v => { await api('POST', '/api/users', v); setTimeout(route, 600); })),
    h('div', { class: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, ['اسم المستخدم', 'الاسم', 'الدور', 'لوحة الأرباح', 'الحالة', ''].map(x => h('th', {}, x)))),
      h('tbody', {}, rows.map(u => h('tr', {},
        h('td', { class: 'ltr' }, u.username), h('td', {}, u.name), h('td', {}, u.role === 'owner' ? 'مالك' : 'فريق'),
        h('td', {}, u.role === 'owner' ? 'دائماً' : h('input', { type: 'checkbox', checked: u.canDashboard, onchange: e => update({ id: u.id, canDashboard: e.target.checked }) })),
        h('td', {}, h('span', { class: 'tag' }, u.active ? 'مفعّل' : 'غير مفعّل / بانتظار الموافقة')),
        h('td', {}, u.role !== 'owner' && [
          h('button', { onclick: () => update({ id: u.id, active: !u.active }) }, u.active ? 'إيقاف' : 'تفعيل'), ' ',
          h('button', { onclick: () => { const p = prompt(`كلمة مرور مؤقتة لـ ${u.username} (12 حرفاً على الأقل وفيها رمز). سيُطلب منه تغييرها عند الدخول.`); if (p) update({ id: u.id, password: p }); } }, 'كلمة مرور مؤقتة')])))))),
    h('p', { class: 'count' }, 'الحسابات التي سجلت بنفسها تحتاج تفعيلًا من هنا. المستخدم المضاف بكلمة مرور مؤقتة يغيّرها عند أول دخول.'),
  ];
}

const accountPage = () => [h('h2', {}, 'حسابي'), h('div', { class: 'panel' }, h('h3', {}, 'تغيير كلمة المرور'),
  form([['old', 'كلمة المرور الحالية', 'password'], ['new', 'كلمة المرور الجديدة', 'password']], 'حفظ', v => api('POST', '/api/password', v).then(() => 'تم تغيير كلمة المرور')))];

const saved = (url, text) => async v => { const r = await api('POST', url, v); setTimeout(route, 700); return typeof text === 'function' ? text(r) : text; };
const EXTRA = {
  inventory: () => h('details', { class: 'panel' }, h('summary', {}, 'إضافة منتج جديد'), form(
    [['sku', 'SKU'], ['fnsku', 'FNSKU'], ['asin', 'ASIN'], ['name', 'اسم المنتج'], ['account', 'الحساب', 'select', ['Axel', 'Novena']], ['quantity', 'رصيد البداية', 'number'], ['cost', 'التكلفة', 'number'], ['price', 'سعر البيع', 'number'], ['country', 'البلد'], ['link', 'الرابط']],
    'إضافة المنتج', saved('/api/products', 'تمت الإضافة'))),
  shipments: () => h('details', { class: 'panel' }, h('summary', {}, 'إضافة شحنة جديدة'), form(
    [['account', 'الحساب', 'select', ['Axel', 'Novena']], ['po', 'رقم الشحنة (FBA…)'], ['date', 'التاريخ', 'date'], ['text', 'الصق الصفوف من ملف الشحنة (بالعناوين)، أو سطور: SKU ثم الكمية', 'textarea', 'SKU\tQuantity']],
    'إضافة الشحنة', saved('/api/shipments', r => `تمت إضافة ${r.added} صف`))),
};

async function route() {
  const name = location.hash.slice(1);
  if (name === 'report' && me.canDashboard) {
    root.replaceChildren(h('p', {}, 'جارٍ تجهيز التقرير…'));
    try { root.replaceChildren(await reportPage()); } catch (err) { root.replaceChildren(msg(err.message)); }
    return;
  }
  const nav = NAV.filter(allowed);
  const current = nav.find(n => n[0] === name) || nav[0];
  const main = h('main', {}, h('p', {}, 'جارٍ التحميل…'));
  root.replaceChildren(h('div', { class: 'layout' },
    h('nav', { class: 'side' }, h('h1', {}, 'إدارة أمازون'),
      nav.map(([k, label]) => h('a', { href: '#' + k, class: k === current[0] ? 'on' : '' }, label, k === 'notifications' && h('span', {id:'notification-count',class:'tag'},''))),
      h('div', { class: 'who' }, me.name, h('button', { onclick: async () => { await api('POST', '/api/logout'); me = null; boot(); } }, 'تسجيل الخروج'))),
    main));
  try {
    const page = current[0];
    const content = page === 'dashboard' ? await dashboardPage() : page === 'goods' ? await dashboardPage(GOODS) : page === 'upload' ? await uploadPage() : page === 'notifications' ? await notificationsPage() : page === 'admin' ? await adminPage() : page === 'users' ? await usersPage() : page === 'account' ? accountPage()
      : await tablePage(page, current[1], EXTRA[page] && EXTRA[page]());
    main.replaceChildren(...content.filter(Boolean));
    refreshNotificationBadge().catch(()=>{});
  } catch (err) { main.replaceChildren(msg(err.message)); }
}

const PASSWORD_HINT = '12 حرفاً على الأقل وفيها رمز خاص واحد على الأقل (مثل ! أو @ أو #).';

function authPage(mode = 'login', needsSetup = false) {
  const registering = mode === 'register';
  const user = h('input', { id: 'auth-username', autocomplete: 'username', required: true, dir: 'ltr' });
  const name = h('input', { id: 'auth-name', autocomplete: 'name', dir: 'auto' });
  const pass = h('input', { id: 'auth-password', type: 'password', autocomplete: registering ? 'new-password' : 'current-password', required: true });
  const again = h('input', { id: 'auth-confirm', type: 'password', autocomplete: 'new-password', required: true });
  const note = h('div', { 'aria-live': 'polite' });
  const submit = h('button', { type: 'submit', class: 'primary' }, registering ? 'إنشاء الحساب' : 'دخول');
  root.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'card auth-card' },
    h('h1', {}, 'Axel · إدارة أمازون'),
    h('div', { class: 'auth-tabs' },
      h('button', { type: 'button', class: registering ? '' : 'primary', onclick: () => authPage('login', needsSetup) }, 'تسجيل الدخول'),
      h('button', { type: 'button', class: registering ? 'primary' : '', onclick: () => authPage('register', needsSetup) }, 'إنشاء حساب')),
    h('h2', {}, registering ? 'إنشاء حساب' : 'تسجيل الدخول'),
    h('p', {}, registering ? (needsSetup ? 'أول حساب سيكون المالك، ويمكنه إدارة المستخدمين وربط Amazon وGoogle Sheets.' : 'الحساب الجديد يحتاج تفعيل الأدمن قبل الدخول لبيانات الشركة.') : 'ادخل بحسابك للوصول إلى السيستم.'),
    h('form', { onsubmit: async e => {
      e.preventDefault();
      if (registering && pass.value !== again.value) return note.replaceChildren(msg('كلمتا المرور غير متطابقتين'));
      submit.disabled = true;
      try {
        const result = await api('POST', registering ? '/api/register' : '/api/login', { username: user.value.trim(), name: name.value.trim(), password: pass.value });
        if (result.pendingApproval) { authPage('login', false); document.getElementById('auth-message').replaceChildren(msg(result.message, true)); return; }
        me = result.user;
        if (registering && me.role === 'owner') location.hash = 'admin';
        enter();
      } catch (err) { note.replaceChildren(msg(err.message)); }
      finally { submit.disabled = false; }
    } }, h('div', { id: 'auth-message' }), note,
      h('label', { htmlFor: 'auth-username' }, 'اسم المستخدم أو البريد الإلكتروني', user),
      registering && h('label', { htmlFor: 'auth-name' }, 'الاسم الظاهر', name),
      h('label', { htmlFor: 'auth-password' }, 'كلمة المرور', pass),
      registering && h('label', { htmlFor: 'auth-confirm' }, 'تأكيد كلمة المرور', again),
      registering && h('p', { class: 'count' }, PASSWORD_HINT), submit))));
}

// Shown instead of the app until the user has a compliant password.
async function pendingPage() {
  const note = h('div');
  const logout = h('button', { type: 'button', onclick: async () => { await api('POST', '/api/logout'); me = null; boot(); } }, 'تسجيل الخروج');
  const card = (...kids) => root.replaceChildren(h('div', { class: 'center' }, h('form', { class: 'card', onsubmit: e => { e.preventDefault(); submit(); } }, ...kids, logout)));
  let submit;
  const old = h('input', { type: 'password', placeholder: 'كلمة المرور الحالية', autocomplete: 'current-password', required: true });
  const neu = h('input', { type: 'password', placeholder: 'كلمة المرور الجديدة', autocomplete: 'new-password', required: true });
  const again = h('input', { type: 'password', placeholder: 'كلمة المرور الجديدة مرة أخرى', autocomplete: 'new-password', required: true });
  submit = async () => {
    if (neu.value !== again.value) return note.replaceChildren(msg('كلمتا المرور غير متطابقتين'));
    try { await api('POST', '/api/password', { old: old.value, new: neu.value }); boot(); } catch (err) { note.replaceChildren(msg(err.message)); }
  };
  card(h('h1', {}, 'اختر كلمة مرور جديدة'), h('p', {}, 'مطلوب قبل المتابعة. كلمة المرور ' + PASSWORD_HINT + ' وتُغيَّر مرة كل سنة.'), note, old, neu, again, h('button', { class: 'primary' }, 'حفظ'));
}

const enter = () => { startNotificationPolling(); return me.pending ? pendingPage() : route(); };

async function boot() {
  const s = await api('GET', '/api/me');
  me = s.user;
  if (me) enter(); else authPage(s.needsSetup ? 'register' : 'login', s.needsSetup);
}
window.addEventListener('hashchange', () => me && !me.pending && route());
boot();
