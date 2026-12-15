import {esc,fmt} from '../core.js';
// Amazon's still-open financial cycle per account: shown as payments on their way, not as missing data.
export function pendingPayments(fees){
 const open=(fees||[]).filter(f=>f.pending);if(!open.length)return '';
 const day=iso=>new Date(iso).toISOString().slice(0,10);
 return `<div class="payments-pending">⏳ مدفوعات أمازون لسه جاية: ${open.map(f=>`<strong>${esc(f.account)}</strong> من <bdi dir="ltr">${esc(day(f.pending.from))}</bdi>`).join('، ')}. الدورة المالية لسه مفتوحة (أمازون بتسجل المعاملات متأخرة لحد يومين)؛ الأرقام الحالية محسوبة من اللي وصل، والباقي بيتضاف تلقائيًا.</div>`;
}
export function financialReadiness(data,qualityHref,detailsHref){
 if(!data.financial||data.metrics.profit!==null)return '';
 const f=data.financial;
 const blockers=[data.missingCosts?`${fmt(data.missingCosts)} بند طلب بتكلفة ناقصة`:null,data.missingSales?`${fmt(data.missingSales)} بند طلب بمبلغ بيع ناقص`:null,data.fees?.some(x=>!x.complete)?'تغطية التسويات غير مكتملة':null,...f.reasons||[]].filter(Boolean);
 return `<section class="finance-readiness" aria-labelledby="finance-readiness-title"><div class="finance-readiness-main"><span class="review-label">المالية · تحتاج استكمالًا</span><h2 id="finance-readiness-title">لماذا صافي الربح غير معتمد؟</h2><ul>${(blockers.length?blockers:['بعض مدخلات الحساب المالي غير مكتملة']).map(text=>`<li>${esc(text)}</li>`).join('')}</ul><a class="btn btn-primary" href="${esc(qualityHref)}">فتح النواقص والسجلات المتأثرة ←</a></div><div class="finance-known"><span>مجموع المساهمات المحسوبة حاليًا</span><strong><bdi dir="ltr">${fmt(f.knownContribution)}</bdi> <small>ج.م</small></strong><p>ليس صافي ربح معتمدًا. يستبعد المساهمات مجهولة القيمة وقد يتغير بعد استكمال التسويات ومراجعة الربط.</p><a href="${esc(detailsHref)}">فحص طريقة الحساب والمكوّنات ←</a></div></section>`;
}
