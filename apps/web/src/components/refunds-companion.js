import{api,esc,fmt,query}from'../core.js';
import{scopedHref}from'./report-links.js';
// Under the returns list: what was refunded to customers for the same search, period and account filters, with an
// export of every matching line (CSV, opens in Excel) for manual review.
const SHARED=new Set(['date','account','sku','orderId']);
const SHOWN=200;
const statusLabel={'Returned':'المنتج رجع','No return received':'استرداد بدون رجوع المنتج','Order not in data - not counted':'طلب خارج البيانات (غير محسوب)','مرتجع بدون استرداد':'مرتجع بدون استرداد'};
export async function refundsCompanion(root,model){
 if(!root)return;
 const rules=(model.filters?.rules||[]).filter(rule=>SHARED.has(rule.field));
 const filters=JSON.stringify({match:model.filters?.match==='any'&&rules.length>1?'any':'all',rules});
 const params={q:model.q||'',filters,sort:'date',dir:'desc'};
 const sequence=(root._sequence||0)+1;root._sequence=sequence;
 root.innerHTML='<section class="card refunds-companion"><div class="card-body"><p class="text-secondary mb-0">جاري تحميل اللي اترد للعملاء…</p></div></section>';
 let data;
 try{data=await api('/api/views/refunds?'+new URLSearchParams({...params,page:1,pageSize:SHOWN,meta:0,charts:0}));}
 catch(error){if(root._sequence===sequence)root.innerHTML='<div class="alert alert-warning">تعذّر تحميل جدول الاسترداد: '+esc(error.message)+'</div>';return;}
 if(root._sequence!==sequence||!root.isConnected)return;
 const s=data.refundSummary||{},money=v=>v===null||v===undefined||v===''?'—':`<bdi dir="ltr">${fmt(v)}</bdi>`;
 const exportHref='/api/views/refunds/export?'+query(params);
 const openHref=scopedHref('refunds',{q:model.q||'',filters});
 root.innerHTML=`<section class="card refunds-companion"><div class="card-body">
  <div class="refunds-head"><div><h2 class="card-title mb-1">اللي اترد للعملاء</h2><p class="text-secondary mb-0">نفس الفترة والبحث والفلاتر بتاعة المرتجعات فوق${rules.length||model.q?'':' (كل التواريخ)'}</p></div>
  <div class="d-flex gap-2 flex-wrap"><a class="btn btn-primary btn-sm" href="${esc(exportHref)}" data-refunds-export>تنزيل Excel (CSV) ↓</a><a class="btn btn-sm" href="${esc(openHref)}">فتح جدول الاسترداد كامل ←</a></div></div>
  <div class="business-kpis refunds-kpis"><div><span>إجمالي اللي اترد</span><strong>${money(s.amount)} ج.م</strong><small>${fmt(s.counted||0)} سطر · ${fmt(s.orders||0)} طلب</small></div><div><span>القطع</span><strong>${fmt(s.units||0)}</strong><small>من السطور المحسوبة</small></div>${s.notCounted?`<div><span>غير محسوب</span><strong>${fmt(s.notCounted)} سطر</strong><small>طلبه الأصلي خارج البيانات المستوردة</small></div>`:''}</div>
  ${data.rows.length?`<div class="table-responsive" tabindex="0" role="region" aria-label="جدول اللي اترد للعملاء"><table class="table table-vcenter table-hover"><thead><tr><th>التاريخ</th><th>رقم الطلب</th><th>الحساب</th><th>SKU</th><th>المنتج</th><th>الكمية</th><th>المبلغ المسترد</th><th>الحالة</th><th>تعويض أمازون</th><th>المصدر</th></tr></thead><tbody>${data.rows.map(r=>`<tr><td>${esc(r.date||'')}</td><td><bdi dir="ltr">${esc(r.orderId||'')}</bdi></td><td>${esc(r.account||'')}</td><td><bdi dir="ltr">${esc(r.sku||'')}</bdi></td><td class="refunds-name">${esc(r.name||'')}</td><td>${fmt(r.qty||0)}</td><td>${money(r.amount)}</td><td>${esc(statusLabel[r.status]||r.status||'')}</td><td>${money(r.reimbursed)}</td><td>${esc(r.source||'')}</td></tr>`).join('')}</tbody></table></div>
  ${data.total>data.rows.length?`<p class="small text-secondary mt-2">ظاهر أحدث ${fmt(data.rows.length)} من ${fmt(data.total)} سطر؛ ملف Excel فيه كل السطور.</p>`:''}`:'<p class="text-secondary mt-3 mb-0">مفيش استرداد للعملاء مطابق للفترة والفلاتر دي.</p>'}
 </div></section>`;
}
