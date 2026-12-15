import{api,esc,fmt,state,dateTime}from'../core.js';
import{pendingPayments}from'../components/financial-readiness.js';
import{sourceStatus}from'../components/source-status.js';
import{scopedHref,filteredHref,reportHref}from'../components/report-links.js';
const egp=v=>v===null||v===undefined?'<span class="text-warning">غير مكتمل</span>':`<bdi dir="ltr">${fmt(v)}</bdi>`;
const n=v=>`<bdi dir="ltr">${fmt(v??0)}</bdi>`;
const table=(head,rows,cls='')=>`<div class="table-responsive"><table class="table table-vcenter ${cls}"><thead><tr>${head.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const section=(title,body,link)=>`<section class="card business-section"><div class="card-body"><div class="d-flex justify-content-between align-items-center gap-2"><h2 class="card-title">${title}</h2>${link?`<a class="small" data-no-print href="${esc(link)}">التفاصيل ←</a>`:''}</div>${body}</div></section>`;
const STRONG=new Set(['Net Sales','Net Product Cost','Gross Profit Before Expenses','Total Expenses','Net Profit']);
export function businessView(r){
 const many=r.accounts.length>1;
 const pnl=table(['البند',...(many?r.accounts.map(a=>esc(a.name)):[]),'الإجمالي (ج.م)'],r.pnl.rows.map(row=>`<tr class="${row.strong||STRONG.has(row.metric)?'business-strong':row.sub?'business-sub':''}"><th scope="row">${row.page?`<a data-no-print-link href="${esc(filteredHref(row.page,[{field:'date',op:'between',value:r.from,to:r.to}]))}">${esc(row.label)}</a>`:r.pnl.basis==='cards'?esc(row.label):`<a data-no-print-link href="${esc(reportHref('dashboard',row.metric,state.account?.id||'all',r.from,r.to))}">${esc(row.label)}</a>`}</th>${many?row.byAccount.map(a=>`<td>${egp(a.value)}</td>`).join(''):''}<td>${egp(row.total)}</td></tr>`));
 const warnings=r.pnl.warnings.length?`<div class="alert alert-warning"><strong>صافي الربح غير مكتمل:</strong><ul>${r.pnl.warnings.map(w=>`<li><a href="${esc(w.href)}">${esc(w.label)} (${fmt(w.count)})</a></li>`).join('')}</ul></div>`:'<p class="report-reconciled">صافي الربح مكتمل للفترة: كل الطلبات بتكلفة ومبلغ بيع، والتسويات أو Finances API مغطية الفترة.</p>';
 const c=r.claims,plus=(k,href)=>k?` <a class="text-warning small no-cost-link" href="${esc(href)}" title="افتح البنود اللي مالهاش تكلفة">+ ${fmt(k)} بدون تكلفة ←</a>`:'';
 const claims=table(['المصدر','المستحق تعويضه (وحدة)','اتعوّض (وحدة)','مبلغ التعويض','بدون تعويض (وحدة)','قيمة غير المعوَّض بالتكلفة'],[
  `<tr><th scope="row"><a href="${esc(filteredHref('claims',[{field:'claimStatus',op:'ne',value:'Reimbursed'}]))}">مرتجعات تالفة من المخزن أو الناقل (Amazon Claim)</a></th><td>${n(c.returns.claimable)}</td><td>${n(c.returns.reimbursed)}</td><td>${egp(c.returns.reimbursedAmount)}</td><td>${n(c.returns.notReimbursed)}${c.returns.review?' · مراجعة '+n(c.returns.review):''}</td><td>${egp(c.returns.openLoss)}${plus(c.returns.openLossUnknown,filteredHref('claims',[{field:'claimStatus',op:'ne',value:'Reimbursed'},{field:'costStatus',op:'eq',value:'ناقصة'}]))}</td></tr>`,
  `<tr><th scope="row"><a href="${esc(scopedHref('warehouse-claims'))}">المخزن: ضاع أو اتلف عند أمازون</a></th><td>${n(c.warehouse.lost+c.warehouse.damaged)}</td><td>${n(c.warehouse.reimbursed)}</td><td>${egp(c.warehouse.reimbursedAmount)}</td><td>${n(c.warehouse.open)}</td><td>${egp(c.warehouse.openValue)}${plus(c.warehouse.openValueUnknown,filteredHref('warehouse-claims',[{field:'openQty',op:'gt',value:0},{field:'unitCost',op:'empty'}]))}</td></tr>`,
  `<tr><th scope="row"><a href="${esc(filteredHref('shipments',[{field:'openMissing',op:'gt',value:0}]))}">الشحنات الواردة: ناقص بعد الإغلاق</a></th><td>${n(c.inbound.missing)}${c.inbound.receivedElsewhere?' <small>(اتسلم في شحنة تانية '+fmt(c.inbound.receivedElsewhere)+')</small>':''}</td><td>${n(c.inbound.reimbursed)}</td><td>${egp(c.inbound.reimbursedAmount)}</td><td>${n(c.inbound.open)}</td><td>${egp(c.inbound.openValue)}${plus(c.inbound.openValueUnknown,filteredHref('shipments',[{field:'openMissing',op:'gt',value:0},{field:'costStatus',op:'eq',value:'ناقصة'}]))}</td></tr>`])+
  `<p class="small">مرتجعات تالفة من العميل أو معيبة (Customer Damaged / Defective): <strong>${n(c.returns.ownLossUnits)} وحدة · ${egp(c.returns.ownLoss)}</strong>${plus(c.returns.ownLossUnknown,filteredHref('returns',[{field:'category',op:'ne',value:'Amazon Claim'},{field:'stockAction',op:'eq',value:'Do Not Return To Stock'},{field:'costStatus',op:'eq',value:'ناقصة'}]))} — أمازون لا تعوّض عنها، فهي خسارة عليك ومحسوبة في الأرباح.</p>`;
 const s=r.stock;
 const stock=table(['الحالة (مسمى أمازون)','الوحدات','القيمة بالتكلفة (ج.م)'],s.states.map(x=>`<tr class="${x.key==='total'?'business-strong':''}"><th scope="row">${esc(x.label)}</th><td>${n(x.units)}</td><td>${egp(x.value)}${s.complete?'':' <small class="text-warning">+ أصناف بدون تكلفة</small>'}</td></tr>`))+`<p class="small text-secondary">تفاصيل التالف: ${s.unsellable.map(x=>`${esc(x.label)} ${n(x.units)}`).join(' · ')}${s.missingCostSkus?` · <a class="text-warning" href="${esc(filteredHref('inventory',[{field:'costStatus',op:'eq',value:'ناقصة'},{field:'stock',op:'gt',value:0}]))}">${fmt(s.missingCostSkus)} صنف عليه مخزون بدون تكلفة ←</a>`:''}</p>`;
 const ship=table(['حالة الوصول','سطور','مُرسل','مُستلم','في الطريق','ناقص'],r.shipments.deliveries.map(x=>`<tr><th scope="row">${esc(x.state)}</th><td>${n(x.lines)}</td><td>${n(x.shipped)}</td><td>${n(x.received)}</td><td>${n(x.inTransit)}</td><td>${n(x.missing)}</td></tr>`));
 const o=r.orders,ret=r.returnsInPeriod;
 const activity=`<div class="business-kpis">${[['طلبات مشحونة',o.orders],['وحدات مباعة',o.units],['قيمة المبيعات (ج.م)',o.value],['وحدات ملغاة',o.cancelledUnits],['وحدات بانتظار الشحن',o.pendingUnits],['طلبات استبدال',o.replacements],['وحدات مرتجعة',ret.units],['مرتجع صالح للمخزن',ret.sellable],['مرتجع تالف',ret.unsellable],['نسبة المرتجع %',ret.rate],['مرتجع بدون استرداد',c.returns.noRefund]].map(([l,v])=>`<div><span>${l}</span><strong>${n(v)}</strong></div>`).join('')}</div>`;
 const top=r.topProducts.length?table(['الحساب','SKU','المنتج','وحدات','المبيعات','التكلفة'],r.topProducts.map(p=>`<tr><td>${esc(p.account)}</td><td><bdi dir="ltr">${esc(p.sku)}</bdi></td><td>${esc(p.name)}</td><td>${n(p.units)}</td><td>${egp(p.value)}</td><td>${egp(p.cost)}</td></tr>`)):'<p class="text-secondary">لا توجد مبيعات في الفترة</p>';
 return `<div class="business-head"><div><h2>التقرير الشامل · ${esc(state.workspace.name)} / ${esc(state.account?.name||'كل الحسابات')}</h2><p>الفترة ${esc(r.from)} ← ${esc(r.to)} · أُعد ${esc(dateTime(r.generatedAt))}</p></div><button type="button" class="btn btn-primary" data-no-print data-print>طباعة / حفظ PDF</button></div><div data-business-sources data-no-print></div>`+
  section('الأرباح والخسائر (P&L)',pendingPayments(r.pnl.fees)+warnings+pnl,scopedHref('dashboard',{from:r.from,to:r.to}))+
  section('النشاط في الفترة',activity,scopedHref('orders'))+
  section('المخزون الآن بحالات أمازون',stock,scopedHref('inventory'))+
  section('التعويضات: اللي اتعوّض واللي لأ',claims+'<p class="small text-secondary">لقطة حالية لكل التواريخ المسحوبة؛ قيمة غير المعوَّض = الوحدات × تكلفة الوحدة، وهي فرصة مطالبة وليست خسارة مؤكدة.</p>',scopedHref('reimbursements'))+
  section('الشحنات الواردة',ship,scopedHref('shipments'))+
  section('أعلى 10 منتجات مبيعًا في الفترة',top,scopedHref('sales'));
}
export async function businessReportPage(root){
 const data=await api('/api/business-report?'+new URLSearchParams({from:state.from,to:state.to}));
 if(!root.isConnected)return;
 root.innerHTML=businessView(data);
 sourceStatus(root.querySelector('[data-business-sources]'),data.sources);
 root.querySelector('[data-print]').onclick=()=>window.print();
}
