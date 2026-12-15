import{api,esc,fmt,state}from'../core.js';
import{routeParams}from'../components/links.js';
import{sourceStatus}from'../components/source-status.js';
import{scopedHref}from'../components/report-links.js';
const n=value=>`<bdi dir="ltr">${fmt(value)}</bdi>`;
const egp=value=>value===null||value===undefined?'غير متاحة':`<bdi dir="ltr">${fmt(value)}</bdi> ج.م`;
const STATE={received:['اتسلم','success'],transit:['تحت التسليم','warning'],receiving:['تحت التسليم','warning'],missing:['مفقود / ناقص','danger']};
const badge=key=>{const[label,tone]=STATE[key]||[key,'neutral'];return `<span class="record-status ${tone}">${esc(label)}</span>`;};
export function productHref(sku,accountId,workspaceId=state.workspace.id){return '#product?'+new URLSearchParams({sku,workspace:workspaceId,account:accountId});}
// One stage of the journey: title, a few figures, and a link to the full list.
const stage=(title,rows,href,note='')=>`<section class="lifecycle-stage"><h3>${title}</h3><dl>${rows.map(([label,value,tone])=>`<div${tone?` class="is-${tone}"`:''}><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>${note?`<p>${note}</p>`:''}${href?`<a href="${esc(href)}">التفاصيل ←</a>`:''}</section>`;
const list=(title,rows,cols,empty)=>`<section class="card"><div class="card-body"><h3 class="card-title">${title}</h3>${rows.length?`<div class="table-responsive" role="region" tabindex="0" aria-label="${esc(title)}"><table class="table table-vcenter"><thead><tr>${cols.map(c=>`<th scope="col">${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+cols.map(c=>`<td>${c[1](r)}</td>`).join('')+'</tr>').join('')}</tbody></table></div>`:`<p class="text-secondary">${empty}</p>`}</div></section>`;
export function lifecycleView(l){
 const filter=page=>scopedHref(page,{filters:JSON.stringify({match:'all',rules:[{field:'sku',op:'eq',value:l.product.sku}]})},l.account.id);
 const s=l.stock;
 const journey=[
  stage('١. الشحنات الواردة',[['عدد الشحنات',n(l.inbound.count)],['أُرسل',n(l.inbound.shipped)],['اتسلم',n(l.inbound.received),'success'],['تحت التسليم',n(l.inbound.inTransit),l.inbound.inTransit?'warning':''],['مفقود / ناقص',n(l.inbound.missing),l.inbound.missing?'danger':''],['قيمة الناقص',egp(l.inbound.missingValue)]],filter('shipments')),
  stage('٢. المخزون الآن',s?[['متاح للبيع',n(s.available),'success'],['محجوز / قيد النقل',n(s.reserved)],['غير صالح',n(s.unsellable),s.unsellable?'danger':''],['تحت التحقيق',n(s.researching)],['في الطريق لأمازون',n(s.inbound)],['قيمة المخزون',egp(s.value)]]:[['المخزون','غير متاح']],filter('inventory'),'حسب عدّ أمازون نفسه.'),
  stage('٣. المبيعات',[['طلبات',n(l.sold.orders)],['وحدات مباعة',n(l.sold.units),'success'],['قيمة البيع',egp(l.sold.value)],['تكلفة المباع',l.sold.costKnown?egp(l.sold.cost):'تكلفة ناقصة'],['وحدات ملغاة',n(l.sold.cancelledUnits)]],filter('orders')),
  stage('٤. المرتجعات',[['رجع',n(l.returned.units)],['رجع المخزن صالح',n(l.returned.backToStock),'success'],['رجع غير صالح',n(l.returned.unsellable),l.returned.unsellable?'danger':''],['استرداد بدون رجوع المنتج',n(l.returned.refundedWithoutReturn.units),l.returned.refundedWithoutReturn.units?'warning':''],['مبلغ الاسترداد بدون رجوع',egp(l.returned.refundedWithoutReturn.amount)],['خسارة غير معوّضة',egp(l.returned.loss)]],filter('returns')),
  stage('٥. التعويضات',[['تعويضات الطلبات',egp(l.reimbursed.order.amount)+' · '+n(l.reimbursed.order.units)+' وحدة'],['تعويضات المخزون',egp(l.reimbursed.inventory.amount)+' · '+n(l.reimbursed.inventory.units)+' وحدة']],filter('reimbursements'),'تعويضات المخزون: ضاع أو اتلف في المخزن أو في الشحنة الواردة.'),
  stage('٦. السحب والإعدام',[['أوامر سحب',n(l.removed.orders)],['اتشحن لك',n(l.removed.shippedBack)],['اتعدم',n(l.removed.disposed)],['قيد التنفيذ',n(l.removed.inProcess),l.removed.inProcess?'warning':''],['رسوم السحب',egp(l.removed.fees?-l.removed.fees:0)],['غير صالح لم يُسحب أو يُعوّض',n(l.unsellableOpen),l.unsellableOpen?'danger':'']],filter('removals'),'المرتجع غير الصالح المتبقي تقدير من المرتجعات والسحوبات؛ رقم أمازون لغير الصالح في خانة المخزون.'),
 ].join('');
 const reasons=[...l.reimbursed.inventory.reasons.map(r=>({...r,scope:'مخزون'})),...l.reimbursed.order.reasons.map(r=>({...r,scope:'طلب'}))];
 return `<section class="card order-identity"><div class="card-body"><small>منتج · ${esc(l.account.name)}</small><h2>${esc(l.product.name||l.product.sku)}</h2><div class="order-meta"><span>SKU <bdi dir="ltr">${esc(l.product.sku)}</bdi></span><span>ASIN <bdi dir="ltr">${esc(l.product.asin||'—')}</bdi></span>${l.product.fnsku?`<span>FNSKU <bdi dir="ltr">${esc(l.product.fnsku)}</bdi></span>`:''}<span>تكلفة الوحدة: ${l.product.costKnown?egp(l.product.unitCost):'ناقصة'}</span></div></div></section><div data-product-sources></div><h2 class="lifecycle-heading">رحلة المنتج</h2><div class="lifecycle-journey">${journey}</div>`+
  list('الشحنات الواردة',l.shipments,[['الشحنة',r=>`<bdi dir="ltr">${esc(r.po)}</bdi>`],['التاريخ',r=>esc(r.date||'—')],['حالة أمازون',r=>esc(r.status||'—')],['أُرسل',r=>n(r.shipped)],['اتسلم',r=>n(r.received)],['تحت التسليم',r=>n(r.inTransit)],['ناقص',r=>n(r.missing)],['الوضع',r=>badge(r.state)]],'لا توجد شحنات مسجّلة لهذا المنتج')+
  list('أسباب التعويض',reasons,[['النوع',r=>esc(r.scope)],['السبب',r=>esc(r.reason)],['عدد',r=>n(r.count)],['وحدات نقدية',r=>n(r.cashQty)],['وحدات في المخزن',r=>n(r.inventoryQty)],['المبلغ',r=>egp(r.amount)]],'لا توجد تعويضات')+
  list('حركة المخزن كما سجّلتها أمازون',Object.entries(l.events).map(([event,qty])=>({event,qty})),[['الحركة',r=>esc(r.event)],['الكمية',r=>n(r.qty)]],'لا توجد حركات مسجّلة')+
  list('المبيعات حسب الشهر',l.salesByMonth,[['الشهر',r=>esc(r.month)],['وحدات',r=>n(r.units)],['القيمة',r=>egp(r.value)]],'لا توجد مبيعات')+
  `<section class="card"><div class="card-body"><h3 class="card-title">السجل الزمني للمنتج</h3>${l.timeline.length?'<ol class="order-timeline">'+l.timeline.map(e=>`<li><time>${esc(e.date)}</time><strong>${esc(e.title)}</strong><span>${badge(e.state)}</span></li>`).join('')+'</ol>':'<p class="text-secondary">لا توجد أحداث</p>'}</div></section>`;
}
export async function productPage(root){
 const params=routeParams(),sku=params.get('sku');
 if(!sku){root.innerHTML='<div class="alert alert-warning">كود المنتج غير محدد. <a href="'+esc(scopedHref('inventory'))+'">المنتجات والمخزون</a></div>';return;}
 if(!state.account){root.innerHTML='<div class="alert alert-warning">اختر حساب Amazon أولًا؛ نفس الـSKU ممكن يكون في أكثر من حساب.</div>';return;}
 const data=await api('/api/products/lifecycle?'+new URLSearchParams({sku}));
 if(!root.isConnected)return;
 root.innerHTML=`<div class="order-page-actions"><a class="btn" href="${esc(scopedHref('inventory'))}">→ المنتجات والمخزون</a></div>`+lifecycleView(data);
 sourceStatus(root.querySelector('[data-product-sources]'),data.sources);
}
