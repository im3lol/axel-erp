// Explain existing report arithmetic using its scoped derived records.
// This module never substitutes a partial sum for an incomplete report value.
const {fail,finance}=require('../../services/http');
const store=require('../../repositories/data.repository');
const {dates,report}=require('./service');
const {labels}=require('./metrics');
const {present}=require('./cost-presentation');
const fees=new Set(['Selling Fees','FBA Fees','Other Transaction Fees','FBA Inventory Fee','Shipping Services','Removal / Return Fee','Other Fees','Amazon Fees']);
const {saleCandidate,needsReview}=require('@axel/domain/src/order-sales');
const live=saleCandidate,all=()=>true;
const atom=(source,value,where=all,current=false,cost=false)=>({source,value,where,current,cost});
const atoms={
 sales:atom('orders',r=>r.itemPrice,live),deductions:atom('deductions',r=>r.amount),reimb:atom('reimbursements',r=>r.amount),
 orderCost:atom('orders',r=>r.totalCost,live,false,true),reimbCost:atom('reimbursements',r=>r.productCost,r=>r.impact,false,true),returnCost:atom('returns',r=>r.returnedCost,r=>r.sellable,false,true),loss:atom('losses',r=>r.loss,all,false,true),disposal:atom('disposals',r=>r.loss,all,false,true),
 amazonFees:atom('expenses',r=>r.amount,r=>fees.has(r.category)),ads:atom('expenses',r=>r.amount,r=>r.category==='Ads'),storage:atom('expenses',r=>r.amount,r=>r.category==='Storage Fees'),subscription:atom('expenses',r=>r.amount,r=>r.category==='Subscription'),manual:atom('expenses',r=>r.amount,r=>r.category==='Manual'),
 sold:atom('orders',r=>r.qty,live),returned:atom('returns',r=>r.qty),sellable:atom('returns',r=>r.qty,r=>r.sellable),lostQty:atom('losses',r=>r.qty),
 stock:atom('inventory',r=>r.stock,all,true),stockCost:atom('inventory',r=>r.cost==null?null:r.stock*r.cost,all,true,true),stockSale:atom('inventory',r=>r.stock*r.price,all,true),unsellable:atom('inventory',r=>r.amzUnfulfillable||0,all,true),inbound:atom('inventory',r=>r.amzInbound||0,all,true),
 sent:atom('shipments',r=>r.shipped),sentCost:atom('shipments',r=>r.unitCost==null?null:r.shipped*r.unitCost,all,false,true),received:atom('shipments',r=>r.received),missing:atom('shipments',r=>r.missing||0),missingCost:atom('shipments',r=>r.lossValue,all,false,true),
};
for(const [key,event,sign]of [['ledgerReceived','Receipts'],['ledgerShipped','Shipments'],['ledgerReturns','CustomerReturns'],['ledgerLost','Adjustments',-1],['ledgerFound','Adjustments',1],['ledgerRemoved','VendorReturns']])atoms[key]=atom('ledger',r=>Math.abs(r.qty),r=>r.event===event&&(!sign||Math.sign(r.qty)===sign));
const netSales={sales:1,deductions:-1,reimb:1},netCost={orderCost:1,reimbCost:1,returnCost:-1,loss:-1},charges={amazonFees:1,ads:1,storage:1,subscription:1},expenses={...charges,loss:1,disposal:1,manual:1};
const combine=(...parts)=>{const result={};for(const [map,sign]of parts)for(const[key,value]of Object.entries(map))result[key]=(result[key]||0)+value*sign;return Object.fromEntries(Object.entries(result).filter(([,v])=>v));};
const grossProfit=combine([netSales,1],[netCost,-1]);
const plans={
 'Gross Sales':{sales:1},'Return Sales Deduction':{deductions:1},'Reimbursement Sales':{reimb:1},'Net Sales':netSales,
 'Orders Product Cost':{orderCost:1},'Reimbursement Product Cost':{reimbCost:1},'Sellable Returned Cost':{returnCost:1},'Loss Returned Cost':{loss:1},'Net Product Cost':netCost,'Gross Profit Before Expenses':grossProfit,
 'Amazon Fees':{amazonFees:1},Ads:{ads:1},'Storage Fees':{storage:1},Subscription:{subscription:1},Losses:{loss:1},'Disposal Losses':{disposal:1},'Manual Expenses':{manual:1},'Total Expenses':expenses,'Net Profit':combine([grossProfit,1],[expenses,-1]),'Amazon Charges':charges,'Net Sales After Amazon Charges':combine([netSales,1],[charges,-1]),
 'Units Sold':{sold:1},'Returned Qty':{returned:1},'Loss Qty':{lostQty:1},'Current Stock Qty':{stock:1},'Current Stock Cost Value':{stockCost:1},'Expected Stock Sales Value':{stockSale:1},'Shipment Sent Qty':{sent:1},'Shipment Sent Cost':{sentCost:1},
 'Cost of Units Sold':{orderCost:1},'Units Returned':{returned:1},'Sellable Units Returned':{sellable:1},'Cost of Sellable Returns':{returnCost:1},'Units Sent to Amazon':{sent:1},'Cost of Units Sent':{sentCost:1},'Units Received by Amazon':{received:1},'Units Missing from Shipments':{missing:1},'Value Missing from Shipments':{missingCost:1},
 'Ledger Received':{ledgerReceived:1},'Ledger Shipped to Customers':{ledgerShipped:1},'Ledger Customer Returns':{ledgerReturns:1},'Ledger Damaged or Lost':{ledgerLost:1},'Ledger Found':{ledgerFound:1},'Ledger Removed':{ledgerRemoved:1},'Stock Now':{stock:1},'Stock Cost Value':{stockCost:1},'Stock Sales Value':{stockSale:1},'Unsellable Units Now':{unsellable:1},'Units on the Way to Amazon':{inbound:1},
};
const componentLabels={sales:'قيمة بيع البنود',deductions:'خصم المرتجعات',reimb:'التعويضات',orderCost:'تكلفة الطلبات',reimbCost:'تكلفة التعويضات',returnCost:'تكلفة المرتجعات الصالحة',loss:'الخسائر',disposal:'خسائر الإعدام',amazonFees:'رسوم Amazon',ads:'الإعلانات',storage:'التخزين',subscription:'الاشتراك',manual:'المصروفات اليدوية'};
const sourceLabels={orders:'الطلبات',deductions:'خصومات المرتجعات المعتمدة',reimbursements:'التعويضات',returns:'المرتجعات',losses:'الخسائر',disposals:'أوامر الإعدام',expenses:'المصروفات',inventory:'لقطة المخزون الحالية',shipments:'الشحنات',ledger:'سجل المخزون'};
function contributions(d,plan,from,to){
 const rows=[];
 for(const[key,coefficient]of Object.entries(plan)){
  const part=atoms[key];let index=0;
  for(const original of d[part.source]||[]){
   if(!part.where(original)||!part.current&&(!original.date||original.date<from||original.date>to))continue;
   const row=part.cost||['orders','reimbursements'].includes(part.source)?present(part.source,original):original;
   let value=part.value(row);if(!Number.isFinite(value)||key==='deductions'&&row.amountKnown===false)value=null;
   // Multiplying unknown cost by zero must still produce zero, not an invented missing amount.
   if(part.cost&&((key==='stockCost'&&row.stock===0)||(key==='sentCost'&&row.shipped===0)||(key==='missingCost'&&!row.missing)||(key==='orderCost'&&row.qty===0)||(key==='returnCost'&&row.qty===0)||(key==='reimbCost'&&row.cashQty===0)))value=0;
   if(part.source==='orders'&&needsReview(row))value=null;
   rows.push({id:key+':'+(original.id??index++),component:componentLabels[key]||sourceLabels[part.source],source:sourceLabels[part.source],sourceView:part.source==='deductions'?'refunds':part.source==='disposals'?'removals':part.source,sourceId:original.id,priceBasis:key==='sales'?(row.salesEstimate?'تقديري · سعر وحدة Amazon × الكمية':row.salesSource||'بيانات الطلب'):'',asin:row.asin||'',missingReason:value===null?(needsReview(row)?row.salesReason:key==='sales'?(row.priceReason||'مبلغ البيع غير متاح'):key==='sold'?'كمية الطلب غير متاحة':key==='deductions'?'قيمة الرد المالي غير متاحة':part.cost?(row.costReason||'تكلفة أو كمية غير متاحة'):'قيمة المصدر غير متاحة'):'',account:row.account,date:part.current?null:row.date,orderId:row.orderId||'',sku:row.sku||'',reference:String(row.reimbursementId||row.po||row.reference||row.id||''),description:row.description||row.name||row.title||row.reason||row.eventAr||'',coefficient,value,contribution:value===null?null:coefficient*value,costStatus:value===null?'ناقصة':'متاحة'});
  }
 }
 return rows;
}
async function build(req){
 const kind=req.query.get('report'),metric=req.query.get('metric');if(!['dashboard','forecast','goods'].includes(kind)||!plans[metric])throw fail(400,'التقرير أو البند غير صالح');if(['dashboard','forecast'].includes(kind))finance(req);
 const {from,to}=dates(req.query),source=await store.derived(req.scope.names),d=kind==='forecast'?require('@axel/domain/src/sales-forecast').forecastData(source):source,summary=await report(req.scope,kind==='goods'?'goods':kind==='forecast'?'forecast':'profit',from,to),reported=summary.rows.find(row=>row.metric===metric);if(!reported)throw fail(400,'البند غير موجود في هذا التقرير');
 const rows=contributions(d,plans[metric],from,to),known=rows.filter(row=>row.contribution!==null).reduce((sum,row)=>sum+row.contribution,0),missing=rows.filter(row=>row.contribution===null).length;
 summary.reviewActions=require('./review-actions').reviewActions(req.scope,summary,metric);
 for(const row of rows){const account=req.scope.accounts.find(a=>a.name===row.account);row.sourceLink=account&&row.sourceId!=null?'#'+row.sourceView+'?'+new URLSearchParams({workspace:req.scope.workspace.id,account:account.id,from,to,q:'',filters:JSON.stringify({match:'all',rules:[{field:'recordId',op:'eq',value:String(row.sourceId)}]})}):'';}
 const explanation={report:kind,metric,label:kind==='forecast'&&metric==='Net Profit'?'ربح متوقع بالرسوم المسجلة':labels[metric]||metric,from,to,current:Object.keys(plans[metric]).every(key=>atoms[key].current),reported:reported.total,knownSubtotal:known,missingRecords:missing,reconciled:reported.total!==null&&!missing&&Math.abs(known-reported.total)<0.01,components:Object.entries(plans[metric]).map(([key,coefficient])=>({label:componentLabels[key]||sourceLabels[atoms[key].source],coefficient}))};
 return {name:'report-details',sourceViews:[...new Set(Object.keys(plans[metric]).map(key=>({deductions:'refunds',expenses:'transactions'}[atoms[key].source]||atoms[key].source)))],cols:[['component','المكوّن'],['account','الحساب'],['date','التاريخ','d'],['source','المصدر'],['orderId','رقم الطلب'],['sku','SKU'],['asin','ASIN'],['missingReason','سبب نقص القيمة'],['priceBasis','أساس مبلغ البيع'],['sourceLink','فتح السجل الأصلي','l'],['reference','المرجع'],['description','الوصف'],['coefficient','معامل الجمع / الخصم','n'],['value','القيمة الأصلية','m'],['contribution','المساهمة في الرقم','m'],['costStatus','حالة القيمة']].map(([k,label,t='s'])=>({k,label,t})),rows,summary:{...summary,explanation}};
}
async function load(req){
 const db=require('../../database/client');
 for(let attempt=0;attempt<3;attempt++){
  const before=(await db.query('SELECT version FROM data_revision WHERE id=1')).rows[0].version,result=await build(req),after=(await db.query('SELECT version FROM data_revision WHERE id=1')).rows[0].version;
  if(before===after)return result;
 }
 throw fail(409,'بيانات التقرير تتغير أثناء المزامنة؛ أعد المحاولة للحصول على كشف متسق');
}
module.exports={load,contributions,plans};
