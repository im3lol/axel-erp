const {saleCandidate,needsReview}=require('@axel/domain/src/order-sales');
const {day,numeric}=require('./filtering');
const number=value=>numeric(value)??0;
const sum=(rows,key)=>rows.some(r=>Object.hasOwn(r,key)&&r[key]===null)?null:rows.reduce((n,r)=>n+number(r[key]),0);
const unique=rows=>new Set(rows.map(r=>r.account+'::'+(r.orderId||'row-'+r.id))).size;
const card=(label,value,unit='')=>({label,value,unit});
function groups(rows,field,value,limit=8){
 const map=new Map();for(const row of rows){const key=String(row[field]||'غير محدد');if(!map.has(key))map.set(key,[]);map.get(key).push(row);}
 return [...map].map(([label,items])=>({label,value:value(items)})).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)||a.label.localeCompare(b.label)).slice(0,limit);
}
function grouped(id,title,rows,field,calculate,type='bar',unit=''){
 const values=groups(rows,field,calculate);
 return {id,title,type,unit,labels:values.map(r=>r.label),datasets:[{label:title,values:values.map(r=>r.value)}],drilldown:values.map(r=>({field,op:r.label==='غير محدد'?'empty':'eq',...(r.label!=='غير محدد'?{value:r.label}:{})}))};
}
function period(date,bucket){const d=new Date(date+'T00:00:00Z');if(bucket==='month')return date.slice(0,7)+'-01';if(bucket==='week')d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);}
function endPeriod(date,bucket){const d=new Date(date+'T00:00:00Z');if(bucket==='month')d.setUTCMonth(d.getUTCMonth()+1,0);else if(bucket==='week')d.setUTCDate(d.getUTCDate()+6);return d.toISOString().slice(0,10);}
function trend(id,title,rows,dateField,measures,requestedBucket,unit=''){
 const dated=rows.map(r=>({row:r,date:day(r[dateField])})).filter(r=>r.date);
 const dates=dated.map(r=>r.date).sort();
 const bucket=requestedBucket||((Date.parse(dates.at(-1))-Date.parse(dates[0]))/86400000>90?'month':'day');
 const map=new Map();for(const {row,date}of dated){const key=period(date,bucket);if(!map.has(key))map.set(key,[]);map.get(key).push(row);}
 const keys=[...map.keys()].sort();
 if(keys.length){let date=keys[0],last=keys.at(-1),i=0;while(date<=last&&i++<1200){if(!map.has(date))map.set(date,[]);const d=new Date(date+'T00:00:00Z');if(bucket==='month')d.setUTCMonth(d.getUTCMonth()+1);else d.setUTCDate(d.getUTCDate()+(bucket==='week'?7:1));date=d.toISOString().slice(0,10);}}
 const labels=[...map.keys()].sort(),current=period(day(new Date().toISOString()),bucket);
 return {id,title,type:'line',bucket,unit,labels:labels.map(d=>(bucket==='month'?d.slice(0,7):d)+(d===current?' (جارٍ)':'')),datasets:measures.map(m=>({label:m.label,values:labels.map(d=>m.calculate(map.get(d)))})),drilldown:labels.map(d=>({field:dateField,op:'between',value:d,to:endPeriod(d,bucket)})),undated:rows.length-dated.length,partialCurrent:map.has(current)};
}
function analytics(data,rows,bucket){
 const name=data.name,charts=[],cards=[];
 if(!rows.length)return {cards:[card('السجلات المطابقة',0)],charts,notice:'لا توجد بيانات مطابقة للفلاتر.'};
 const live=rows.filter(saleCandidate).map(r=>needsReview(r)?{...r,itemPrice:null,qty:null}:r);
 let notice='الرسوم والإجماليات تشمل كل النتائج المطابقة، وليس الصفحة الحالية فقط.';
 if(name==='sales'){
  const shipped=rows.filter(r=>r.shippingState==='shipped'),waiting=rows.filter(r=>['unshipped','partial'].includes(r.shippingState));
  cards.push(card('طلبات المبيعات',unique(rows)),card('قيمة كل الطلبات',sum(rows,'itemPrice'),'ج.م'),card('المبلغ المعروف حتى الآن',sum(rows.filter(r=>r.itemPrice!==null),'itemPrice'),'ج.م'),card('بنود بمبلغ بيع ناقص',rows.filter(r=>r.itemPrice===null).length),card('قيمة الطلبات المشحونة',sum(shipped,'itemPrice'),'ج.م'),card('قيمة الطلبات المنتظرة والجزئية',sum(waiting,'itemPrice'),'ج.م'));
  charts.push(trend('sales-all','المبيعات حسب تاريخ الطلب',rows,'date',[{label:'قيمة الطلبات',calculate:r=>sum(r,'itemPrice')}],bucket,'ج.م'),grouped('sales-shipping','بنود المبيعات حسب مرحلة الشحن',rows,'shippingState',r=>r.length,'doughnut','بند'));
  const estimates=rows.filter(r=>Number.isFinite(r.estimatedItemPrice));
  cards.push(card('قيمة تقديرية إضافية للمنتظر',sum(estimates,'estimatedItemPrice'),'ج.م'),card('بنود بسعر تقديري',estimates.length));
  notice+=' يشمل الطلبات المشحونة والمنتظرة والجزئية، ويستبعد الملغي وNon-Amazon دائمًا. المبلغ المعروف مجموع جزئي عند وجود أسعار ناقصة؛ هذه قيمة طلبات وليست صافي ربح محقق. التقديرات معروضة منفصلة ولا تُضاف للرسم أو المبيعات المؤكدة؛ تدخل صفحة الربحية المتوقعة فقط.';
 }else if(name==='orders'){
  const orderMap=new Map();for(const r of rows){const key=r.account+'::'+(r.orderId||'row-'+r.id);if(!orderMap.has(key))orderMap.set(key,[]);orderMap.get(key).push(r);}
  const orderStates=[...orderMap.values()].map(lines=>{const states=new Set(lines.map(l=>l.status||'غير محدد'));return {status:states.size>1?'حالات متعددة':[...states][0]};});
  cards.push(card('طلبات فريدة',unique(rows)),card('وحدات المبيعات المشحونة',sum(live,'qty'),'وحدة'),card('قيمة المبيعات المشحونة',sum(live,'itemPrice'),'ج.م'),card('طلبات ملغاة بالكامل',orderStates.filter(r=>/^cancelled$/i.test(r.status)).length));
  charts.push(trend('order-sales','قيمة الطلبات عبر الزمن',live,'date',[{label:'قيمة الطلبات',calculate:r=>sum(r,'itemPrice')}],bucket,'ج.م'));
  charts.push(grouped('order-status','توزيع حالات الطلبات',orderStates,'status',r=>r.length,'doughnut','طلب'));
  charts.push(grouped('order-products','أعلى 8 منتجات بالوحدات المباعة',live,'sku',r=>sum(r,'qty'),'bar','وحدة'));
  notice+=' قيمة الطلبات ليست صافي الربح أو قيمة التسويات؛ يُحتسب المشحون فقط؛ الملغى والمنتظر وقناة Non-Amazon ظاهرون للمتابعة وخارج مبيعات Amazon.';
 }else if(['inventory','reorder'].includes(name)){
  const unknown=rows.some(r=>r.stock>0&&r.costKnown===false);
  cards.push(card('المنتجات',rows.length),card('المخزون الحالي',sum(rows,'stock'),'وحدة'),card('مخزون منخفض',rows.filter(r=>r.stock<=1).length),card('قيمة المخزون بالتكلفة',unknown?null:sum(rows,'stockValue'),'ج.م'));
  charts.push(grouped('stock-accounts','المخزون حسب الحساب',rows,'account',r=>sum(r,'stock'),'bar','وحدة'),grouped('stock-products','أعلى 8 منتجات بالمخزون الحالي',rows,'sku',r=>sum(r,'stock'),'bar','وحدة'));
  notice+=' المخزون لقطة حالية، وليس مخزونًا تاريخيًا. قيمة المخزون غير مكتملة عند غياب تكلفة منتج.';
 }else if(['dashboard','forecast','goods'].includes(name)){
  const wanted=name!=='goods'?['Gross Sales','Net Sales','Net Profit']:['Units Sold','Units Returned','Units Sent to Amazon','Units Received by Amazon'];
  const selected=rows.filter(r=>wanted.includes(r.metricKey));
  for(const row of selected)cards.push(card(row.metric,row.total,name!=='goods'?'ج.م':'وحدة'));
  if(selected.length)charts.push({id:'summary-comparison',title:name!=='goods'?'مقارنة مؤشرات المبيعات والأرباح':'حركة وحدات الفترة',type:'bar',unit:name!=='goods'?'ج.م':'وحدة',labels:selected.map(r=>r.metric),datasets:[{label:'الإجمالي',values:selected.map(r=>r.total)}]});
  notice+=' القيم غير المكتملة تظل غير معروفة ولا تتحول إلى صفر.';
 }else if(name==='monthly'){
  cards.push(card('الشهور المعروضة',rows.length),card('صافي المبيعات',sum(rows,'net'),'ج.م'));
  const ordered=[...rows].sort((a,b)=>a.month.localeCompare(b.month));
  charts.push({id:'monthly-sales',title:'صافي المبيعات الشهري',type:'line',unit:'ج.م',labels:ordered.map(r=>r.month),datasets:[{label:'صافي المبيعات',values:ordered.map(r=>r.net)}]});
  notice+=' الشهر الجاري فترة جزئية؛ صافي المبيعات يختلف عن صافي الربح.';
 }else{
  const config={
   returns:{value:'qty',money:'salesDeduction',category:'category',label:'الوحدات المرتجعة',unit:'وحدة'},
   refunds:{value:'qty',money:'amount',category:'status',label:'الوحدات المستردة',unit:'وحدة'},
   claims:{value:'qty',money:'claimReimbursed',category:'claimStatus',label:'وحدات المطالبات',unit:'وحدة'},
   losses:{value:'qty',money:'loss',category:'reason',label:'الوحدات الخاسرة',unit:'وحدة'},
   reimbursements:{value:'amount',money:'amount',category:'reason',label:'التعويضات',unit:'ج.م'},
   expenses:{value:'amount',money:'amount',category:'category',label:'المصروفات',unit:'ج.م'},
   transactions:{value:'total',money:'total',category:'type',label:'صافي المعاملات الموقّع',unit:'ج.م'},
   shipments:{value:'shipped',category:'status',label:'الوحدات المرسلة',unit:'وحدة'},
   ledger:{value:'qty',category:'eventAr',label:'صافي حركة الوحدات الموقّع',unit:'وحدة'},
   removals:{value:'requested',money:'fee',category:'status',label:'الوحدات المطلوبة للإزالة',unit:'وحدة'},
  }[name];
  if(!config)return null;
  cards.push(card('السجلات المطابقة',rows.length),card(config.label,sum(rows,config.value),config.unit));
  if(config.money&&config.money!==config.value)cards.push(card({salesDeduction:'قيمة بيع المرتجعات',amount:'القيمة',claimReimbursed:'التعويض الفعلي',loss:'الخسائر',fee:'رسوم الإزالة'}[config.money]||'القيمة',sum(rows,config.money),'ج.م'));
  if(name==='shipments')cards.push(card('مستلم',sum(rows,'received'),'وحدة'),card('ناقص',sum(rows,'missing'),'وحدة'));
  charts.push(trend('activity-trend',config.label+' عبر الزمن',rows,'date',[{label:config.label,calculate:r=>sum(r,config.value)}],bucket,config.unit));
  charts.push(grouped('activity-groups','أعلى 8 حسب '+(data.cols.find(c=>c.k===config.category)?.label||config.category),rows,config.category,r=>sum(r,config.value),'bar',config.unit));
  if(name==='shipments')charts.push({id:'shipment-flow',title:'حركة وحدات الشحنات',type:'bar',unit:'وحدة',labels:['مرسل','مستلم','في الطريق','ناقص'],datasets:[{label:'الوحدات',values:['shipped','received','transit','missing'].map(k=>sum(rows,k))}]});
 }
 return {cards,charts:charts.filter(c=>c.labels.length),notice};
}
module.exports={analytics,trend,groups};
