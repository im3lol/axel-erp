import{dateTime,api,esc,fmt,state,card,empty,toast}from'../core.js';
import{icon}from'../navigation.js';
import{renderCharts}from'../components/charts.js';
import{sourceStatus}from'../components/source-status.js';
import{reportHref,filteredHref,scopedHref}from'../components/report-links.js';
import{openNotification}from'../components/notification-navigation.js';
import {financialReadiness,pendingPayments} from '../components/financial-readiness.js';
import {monthlyNetSales} from '../components/monthly-net-sales.js';
// The period at a glance: sales, returns, reimbursements, stock and expenses, each with money, units and products.
// Money fields are absent for users without financial access; those rows are left out, not shown as zero.
function periodSummary(p,period){
 if(!p)return '';
 const num=v=>`<bdi dir="ltr">${fmt(v??0)}</bdi>`,egp=v=>`<bdi dir="ltr">${fmt(v??0)}</bdi> <small>ج.م</small>`;
 const row=(label,value)=>value===undefined?'':`<div class="ps-row"><span>${label}</span><strong>${value}</strong></div>`;
 const box=(title,ic,href,headline,headlineNote,rows)=>`<a class="ps-card" href="${esc(href)}"><div class="ps-top"><span>${title}</span><span class="metric-icon">${icon(ic)}</span></div><div class="ps-headline">${headline}</div><div class="ps-note">${headlineNote}</div><div class="ps-rows">${rows.join('')}</div></a>`;
 const s=p.sales,r=p.returns,re=p.reimbursements,st=p.stock,ex=p.expenses;
 const cards=[
  box('المبيعات','cart',filteredHref('orders',[period,{field:'salesTreatment',op:'eq',value:'sale'}]),s.value!==undefined?egp(s.value):num(s.units)+' وحدة',esc(state.from)+' ← '+esc(state.to),
   [row('عدد الطلبات',num(s.orders)),row('القطع المباعة',num(s.units)),row('عدد المنتجات (SKU)',num(s.skus)),s.cost===undefined?'':row('تكلفة المباع',egp(s.cost)+(s.costMissing?` <small class="text-warning">+ ${fmt(s.costMissing)} بند بدون تكلفة</small>`:''))]),
  box('المرتجعات','return',filteredHref('returns',[period]),num(r.units)+' قطعة',`${fmt(r.skus)} منتج (SKU)`,
   [row('رجعت صالحة للبيع',num(r.sellableUnits)),row('رجعت تالفة / غير صالحة',num(r.unsellableUnits)),r.cost===undefined?'':row('تكلفة المرتجع',egp(r.cost)),r.refunded===undefined?'':row('اتردّ للعملاء',egp(r.refunded))]),
  box('التعويضات','wallet',filteredHref('reimbursements',[period]),re.amount!==undefined?egp(re.amount):num(re.units)+' قطعة',`${fmt(re.records)} تعويض · ${fmt(re.skus)} منتج (SKU)`,
   [row('القطع المعوّضة',num(re.units)),row('تعويض فلوس (قطع)',num(re.cashUnits)),row('تعويض مخزون (قطع)',num(re.inventoryUnits)),re.cost===undefined?'':row('تكلفة القطع المعوّضة',egp(re.cost))]),
  box('المخزون الحالي','box',scopedHref('inventory'),egp(st.value),'لقطة حالية؛ لا تتقيد بالفترة',
   [row('عدد القطع',num(st.units)),row('عدد المنتجات (SKU)',num(st.skus)),row('في الطريق لأمازون',num(st.inbound)+' قطعة'),st.missingCost?row('<span class="text-warning">منتجات بدون تكلفة</span>',num(st.missingCost)):''])];
 if(ex)cards.push(box('المصاريف','receipt',filteredHref('expenses',[period]),egp(ex.total),'بنفس تقرير مدفوعات أمازون لنفس الأيام (ومعاه المؤجل)',
  [...(ex.rows.length?ex.rows.map(x=>row(esc(x.label),egp(x.amount))):['<div class="ps-row"><span>لا توجد مصاريف في الفترة</span></div>']),
   ...(ex.credits?.length?[`<div class="ps-sub">مبالغ موجبة (لصالحك) في التقرير · ${egp(ex.creditsTotal)}</div>`,...ex.credits.map(x=>row(esc(x.label),egp(x.amount)))]:[])]));
 const lines=p.profitLines;
 if(lines){
  // The same lines and figures as the comprehensive report and the dashboard: one calculation (logic.dashboard).
  const money=v=>v===null||v===undefined?'<span class="text-warning">غير مكتمل</span>':egp(v);
  const line=m=>lines.find(l=>l.metric===m);
  const show=m=>{const l=line(m);return l?row(esc(l.label),money(l.total)):'';};
  const detail=`<div class="ps-row ps-detail"><span>${['Orders Product Cost','Reimbursement Product Cost','Sellable Returned Cost'].map(line).filter(Boolean).map(l=>esc(l.label)+' '+money(l.total)).join(' · ')}</span></div>`;
  cards.push(box('صافي الربح','chart',reportHref('dashboard','Net Profit'),money(line('Net Profit')?.total??null),'صافي المبيعات − صافي تكلفة المنتجات − المصاريف',
   [show('Gross Sales'),show('Return Sales Deduction'),show('Reimbursement Sales'),show('Net Sales'),show('Net Product Cost'),detail,show('Total Expenses'),
    p.sales?.costMissing?`<div class="ps-row"><span class="text-warning">${fmt(p.sales.costMissing)} بند مبيعات بدون تكلفة؛ الربح أعلى من الحقيقي لحد ما تتسجل</span></div>`:'']));
 }
 return `<section class="period-summary" aria-label="ملخص الفترة">${cards.join('')}</section>`;
}
export async function overview(root){
 const period={field:'date',op:'between',value:state.from,to:state.to},filters={match:'all',rules:[period]};
 const charts=api('/api/views/orders?'+new URLSearchParams({filters:JSON.stringify(filters),meta:0,pageSize:10})).then(data=>({data}),error=>({error}));
 const[data,status,notifications]=await Promise.all([api('/api/overview?'+new URLSearchParams({from:state.from,to:state.to})),api('/api/data-status'),api('/api/notifications?limit=6')]);if(!root.isConnected)return;
 const metrics=[['المبيعات',data.metrics.sales,'ج.م','chart','dashboard','Gross Sales'],['صافي الربح',data.metrics.profit,'ج.م','chart','dashboard','Net Profit'],['الوحدات المباعة',data.metrics.unitsSold,'وحدة','cart','goods','Units Sold'],['المخزون الحالي',data.metrics.stock,'وحدة','box','goods','Stock Now',true],['قيمة المخزون',data.metrics.stockValue,'ج.م','wallet','goods','Stock Cost Value',true],['في الطريق إلى أمازون',data.metrics.inbound,'وحدة','truck','goods','Units on the Way to Amazon',true],['المرتجعات',data.metrics.returns,'وحدة','return','goods','Units Returned']].filter(m=>m[1]!==undefined&&(!data.period||m[5]==='Net Profit'&&!data.period.profit));
 const summaryHtml=periodSummary(data.period,period);
 const missingHref=filteredHref('orders',[period,{field:'costStatus',op:'eq',value:'ناقصة'},{field:'salesTreatment',op:'eq',value:'sale'}]),claimsHref=filteredHref('claims',[{field:'claimStatus',op:'ne',value:'Reimbursed'}]);
 root.innerHTML=`${summaryHtml}<div class="metric-grid">${metrics.map(([title,value,unit,ic,report,metric,current])=>`<a class="metric-card metric-drill" href="${esc(reportHref(report,metric))}"><div class="metric-top"><span>${title}</span><span class="metric-icon">${icon(ic)}</span></div><div class="metric-value">${value===null?'قيد المراجعة':fmt(value)} <span class="metric-unit">${value==null?'':unit}</span></div><div class="metric-note">${current?'لقطة حالية؛ لا تتقيد بالفترة'+(metric==='Stock Cost Value'&&data.stockMissingCost?' · + '+fmt(data.stockMissingCost)+' صنف عليه مخزون بدون تكلفة':''):esc(state.from)+' ← '+esc(state.to)} · عرض المكوّنات ↗</div></a>`).join('')}</div>${pendingPayments(data.fees)}${(data.fees?.some(f=>!f.complete)||data.missingCosts||data.missingSales)?`<div class="financial-warning">البيانات المالية تحتاج استكمالًا: <a href="${esc(missingHref)}">${fmt(data.missingCosts)} بند طلب غير ملغى بتكلفة ناقصة خلال الفترة</a>. ${fmt(data.missingSales||0)} بند بمبلغ بيع ناقص. راجع شاشة النواقص وتغطية التسويات قبل اعتماد الربح.</div>`:''}<div class="two-col"><div><section class="card hero-card mb-3"><div class="card-body p-4"><div class="subheader text-secondary mb-2">مساحة عملك</div><h2>${esc(state.workspace.name)}</h2><p class="text-secondary mb-3">${state.account?'أنت تتابع بيانات '+esc(state.account.name)+' فقط.':'تابع أداء الحسابات معًا، أو اختر حسابًا من القائمة الجانبية.'}</p><div class="d-flex gap-2 flex-wrap"><a href="${esc(scopedHref('orders'))}" class="btn btn-light">مراجعة الطلبات ←</a><a href="${esc(scopedHref('inventory'))}" class="btn btn-light">مراجعة المخزون ←</a></div></div></section>${card('حسابات Amazon',`<div class="d-grid gap-3">${data.accounts.map(a=>{const s=status.accounts.find(s=>s.account===a.name);return `<div class="account-card"><div class="d-flex gap-3 align-items-center"><span class="avatar">${esc(a.name[0])}</span><div><h3>${esc(a.name)}</h3><p>${esc(a.marketplace)} · ${s?'آخر احتساب محلي '+dateTime(s.computed_at):'لا يوجد احتساب مسجّل'}</p><a href="${esc(scopedHref('sync',{},a.id))}">مراجعة مصادر الحساب ←</a></div></div><button class="btn btn-sm scope-switch" data-account="${a.id}">فتح الحساب ←</button></div>`;}).join('')||empty('أضف حساب Amazon لبدء العمل')}</div>`)}</div><div>${card('آخر النشاط',notifications.rows.slice(0,6).map(n=>`<button type="button" class="activity-row activity-open" data-open-activity="${n.id}"><span class="status-dot ${n.kind==='sync-error'?'error':''}"></span><span><span>${esc(n.title)}</span><time>${esc(n.account||state.workspace.name)} · ${dateTime(n.at)}</time></span><span aria-hidden="true">←</span></button>`).join('')||empty('لا يوجد نشاط حتى الآن'),'<a class="ms-auto small" href="'+esc(scopedHref('notifications'))+'">كل الإشعارات ←</a>')}${card('يحتاج متابعة',`<div class="attention-row"><span>أصناف بمخزون منخفض<small>لقطة حالية · مخزون ≤ 1 وASIN مسجّل</small></span><a href="${esc(scopedHref('reorder'))}">${fmt(data.lowStock)} ←</a></div><div class="attention-row"><span>بنود طلبات بتكلفة ناقصة<small>غير ملغاة · خلال الفترة المختارة</small></span><a href="${esc(missingHref)}">${fmt(data.missingCosts)} ←</a></div><div class="attention-row"><span>مرتجعات تحتاج مطالبة<small>كل التواريخ المستوردة</small></span><a href="${esc(claimsHref)}">${fmt(data.openClaims)} ←</a></div>`)}</div></div>`;
 // Stock by Amazon state and what Amazon still owes: current snapshot, all imported dates.
 const s=data.stockStates,c=data.claims,num=v=>`<bdi dir="ltr">${fmt(v??0)}</bdi>`,money=v=>v===null||v===undefined?'قيمة غير مكتملة':`<bdi dir="ltr">${fmt(v)}</bdi> ج.م`;
 if(s&&c){
  const block=document.createElement('div');block.className='overview-status';
  block.innerHTML=`<section class="card"><div class="card-body"><div class="d-flex justify-content-between"><h2 class="card-title">المخزون الآن بحالات أمازون</h2><a class="small" href="${esc(scopedHref('inventory'))}">المخزون ←</a></div><div class="business-kpis">${s.states.map(x=>`<div><span>${esc(x.label)}</span><strong>${num(x.units)} وحدة</strong><small>${money(x.value)}${s.complete?'':' + أصناف بدون تكلفة'}</small></div>`).join('')}</div>${s.missingCostSkus?`<p class="small text-warning mt-2">${fmt(s.missingCostSkus)} صنف عليه مخزون بدون تكلفة؛ القيمة غير مكتملة.</p>`:''}</div></section>
  <section class="card"><div class="card-body"><div class="d-flex justify-content-between"><h2 class="card-title">التعويضات: اللي اتعوّض واللي لأ</h2><a class="small" href="${esc(scopedHref('unreimbursed'))}">كل اللي ما اتعوّضش ←</a></div><div class="business-kpis">
   <a href="${esc(filteredHref('claims',[{field:'claimStatus',op:'ne',value:'Reimbursed'}]))}"><span>مرتجعات تالفة من المخزن/الناقل بدون تعويض</span><strong>${num(c.returns.notReimbursed)} وحدة</strong><small>اتعوّض ${num(c.returns.reimbursed)} · ${money(c.returns.openLoss)}</small></a>
   <a href="${esc(filteredHref('returns',[{field:'category',op:'ne',value:'Amazon Claim'},{field:'stockAction',op:'eq',value:'Do Not Return To Stock'}]))}"><span>تالف من العميل / معيب (خسارة عليك)</span><strong>${num(c.returns.ownLossUnits)} وحدة</strong><small>${money(c.returns.ownLoss)} · أمازون لا تعوّض عنها</small></a>
   <a href="${esc(scopedHref('warehouse-claims'))}"><span>ضاع / اتلف في المخزن بدون تعويض</span><strong>${num(c.warehouse.open)} وحدة</strong><small>اتعوّض ${num(c.warehouse.reimbursed)} · ${money(c.warehouse.openValue)}</small></a>
   <a href="${esc(filteredHref('shipments',[{field:'openMissing',op:'gt',value:0}]))}"><span>ناقص من الشحنات بدون تعويض</span><strong>${num(c.inbound.open)} وحدة</strong><small>اتعوّض ${num(c.inbound.reimbursed)} · ${money(c.inbound.openValue)}</small></a>
   <a href="${esc(filteredHref('refunds',[{field:'status',op:'eq',value:'مرتجع بدون استرداد'}]))}"><span>مرتجع بدون استرداد للعميل</span><strong>${num(c.returns.noRefund)} وحدة</strong><small>${money(c.returns.noRefundValue)} قيمة بيع</small></a>
  </div></div></section>${state.user.canDashboard?`<a class="btn btn-primary" href="${esc(scopedHref('business-report'))}">التقرير الشامل للبيزنيس (P&L) ←</a>`:''}`;
  root.querySelector('.metric-grid').after(block);
 }
 if(state.user.canDashboard){const review=document.createElement('div');review.className='alert alert-info d-flex gap-3 flex-wrap align-items-center';review.innerHTML='<span>اعتماد الأرباح يحتاج تكلفة ومبالغ بيع وتسويات مكتملة.</span><a class="btn btn-sm" href="'+esc(scopedHref('data-quality',{from:state.from,to:state.to}))+'">النواقص ومراجعة الأرقام ←</a>';root.prepend(review);}
 root.querySelectorAll('[data-account]').forEach(b=>b.onclick=()=>document.dispatchEvent(new CustomEvent('axel:scope',{detail:b.dataset.account})));
 root.querySelectorAll('[data-open-activity]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{await openNotification(+b.dataset.openActivity,state);}catch(error){toast(error.message,true);}finally{b.disabled=false;}});
 if(data.financial&&data.metrics.profit===null){root.querySelector('.financial-warning')?.remove();root.querySelector('.alert-info')?.remove();const review=document.createElement('div');review.innerHTML=financialReadiness(data,scopedHref('data-quality',{from:state.from,to:state.to}),reportHref('dashboard','Net Profit'));root.querySelector('.metric-grid').after(review);}
 // Monthly net sales first: the most important view of the page (money: only for users with financial access).
 if(state.user.canDashboard){const monthlyRoot=document.createElement('div');root.prepend(monthlyRoot);api('/api/monthly').then(m=>{if(monthlyRoot.isConnected)monthlyNetSales(monthlyRoot,m,{reportHref:scopedHref('business-report',{from:state.from,to:state.to})});},()=>{if(monthlyRoot.isConnected)monthlyRoot.innerHTML='<div class="alert alert-warning">تعذّر تحميل صافي المبيعات الشهري. أعد فتح الصفحة للمحاولة.</div>';});}
 const sourceRoot=document.createElement('div');root.prepend(sourceRoot);sourceStatus(sourceRoot,status.sources);
 const chartRoot=document.createElement('div');root.append(chartRoot);const result=await charts;if(root.isConnected){if(result.error)chartRoot.innerHTML='<div class="alert alert-warning">تعذّر تحميل الرسم. أعد فتح الصفحة للمحاولة.</div>';else renderCharts(chartRoot,result.data.analytics,{compact:true});}
}
