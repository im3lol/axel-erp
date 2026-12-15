import{esc,fmt,dateTime,card}from'../core.js';
import{scopedHref}from'./report-links.js';
export function ordersSyncStatus(data){
 if(!data)return '';
 const live=data.heartbeat&&Date.now()-Date.parse(data.heartbeat)<90000;
 const labels={pending:'بانتظار أول قراءة',catching_up:'استكمال الصفحات السابقة',current:'اكتملت آخر دورة',review:'تحتاج مراجعة المطابقة',failed:'تعذّر التحديث'};
 return card('الطلبات مباشرة من Amazon',`<p>التشغيل داخل Docker · فحص التغييرات كل 5 دقائق بعد اكتمال الدورة، وقد يتأخر حسب حدود Amazon. التكلفة من الشيت أو اختيارك اليدوي.</p><p>${live?'عامل تحديث الطلبات يعمل':'عامل تحديث الطلبات غير متصل'}</p>`+(data.accounts||[]).map(a=>`<div class="account-card mb-3"><div><h3>${esc(a.name)}</h3><p>${esc(labels[a.status]||'لم تبدأ القراءة المباشرة')}</p><p>آخر دورة مكتملة: ${a.last_success?dateTime(a.last_success):'لم تكتمل بعد'} · التغييرات مقروءة حتى: ${a.cursor_at?dateTime(a.cursor_at):'جاري القراءة الأولى'}</p>${a.error?'<p role="status">'+esc(a.error)+'</p>':''}${Number(a.review_count)?'<a class="btn btn-sm" href="'+esc(scopedHref('data-quality',{filters:JSON.stringify({match:'all',rules:[{field:'issue',op:'eq',value:'مطابقة Orders API تحتاج مراجعة'}]})},a.id))+'">مراجعة '+fmt(a.review_count)+' طلب ←</a>':''}</div></div>`).join(''));
}
