import{esc,dateTime}from'../core.js';
import{scopedHref}from'./report-links.js';
export function sourceStatus(root,sources){
 if(!sources?.length){root.innerHTML='';return;}
 const states={fresh:'فحص ناجح ضمن المهلة',stale:'تأخر الفحص عن المهلة',failed:'تعذّر آخر فحص',review:'الجلب شغال · طلبات تحتاج مراجعة',unknown:'وقت الفحص غير مسجّل'};
 const warning=sources.some(item=>item.state!=='fresh'),failed=sources.some(item=>item.state==='failed');
 const successful=sources.map(item=>item.lastSuccess).filter(value=>value&&Number.isFinite(Date.parse(value))).sort((a,b)=>Date.parse(a)-Date.parse(b));
 const checked=successful.length===sources.length?`أقدم فحص ناجح: ${dateTime(successful[0])}`:'بعض أوقات الفحص غير متاحة';
 root.innerHTML=`<details class="source-status ${warning?'is-warning':''}"><summary><span><strong>مصادر Amazon</strong> · ${failed?'فحص متعذّر':warning?'تحتاج مراجعة':'الفحوص ضمن المهلة'}</span><span>${esc(checked)}</span><small class="source-expand">التفاصيل</small></summary><div class="source-status-body">${sources.map(item=>`<div><strong>${esc(item.account)} · ${esc(item.label)}</strong><span>${esc(states[item.state]||states.unknown)}${item.review?' — '+esc(item.review):''}</span><span>آخر جلب ناجح: <time>${item.lastSuccess?esc(dateTime(item.lastSuccess)):'غير متاح'}</time></span><a href="${esc(scopedHref('sync',{source:item.kind},item.accountId||'all'))}">تفاصيل المصدر ←</a></div>`).join('')}<p>الأوقات تخص فحص وجلب بيانات Amazon، وليست تاريخ آخر حدث أو اكتمال تغطية التقارير. نجاح الجلب لا يضمن اكتمال البيانات ولا يحدّث مرجع تكلفة Google Sheets.</p><a href="${esc(scopedHref('sync'))}">مراجعة حالة المزامنة</a></div></details>`;
}

