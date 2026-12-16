const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const logic=require('@axel/domain');
const scope=require('../workspaces/repository');
const auth=require('../auth/service');
const {owner,finance,fail}=require('../../services/http');
const {report,dates}=require('./service');
const metrics=require('./metrics');
const views=require('./views')(store);
const derivedViews=new WeakMap();
const c=(k,label,t='s',labels)=>({k,label,t,...(labels?{labels}:{})});
async function load(req){
 const name=req.params.name,filter=scope.where(req.scope,'r');
 if(name==='sales'){
  finance(req);
  const orders=await load({...req,params:{...req.params,name:'orders'}});
  return {...orders,name:'sales',sourceViews:['orders'],rows:orders.rows.filter(require('@axel/domain/src/order-sales').isSalesOrder),cols:orders.cols.filter(c=>!['removalLinkStatus','removalReference','salesTreatment','salesReason'].includes(c.k)).concat([c('shippingState','مرحلة الشحن','s',{shipped:'مشحون',unshipped:'بانتظار الشحن',partial:'مشحون جزئيًا',review:'تحتاج مراجعة'})])};
 }
 if(name==='report-details')return require('./breakdown').load(req);
 if(name==='data-quality')return require('./data-quality').load(req);
 if(name==='sheet-costs'){
  const rows=(await db.query("SELECT r.id,r.data FROM rows r WHERE r.kind='product' AND "+filter.text+" AND r.data->>'costSource' LIKE 'Google Sheets%' ORDER BY r.id",filter.values)).rows.map(r=>({...store.parse(r.data),id:r.id}));
  const policies=(await store.derived(req.scope.names)).costPolicies||[];
  const resolvers=new Map();for(const account of new Set(rows.map(r=>r.account)))resolvers.set(account,require('@axel/domain/src/cost-reference').createCostReference(rows.filter(r=>r.account===account),[],policies.filter(r=>r.account===account)));
  for(const row of rows){const resolved=resolvers.get(row.account)(row.sku,row.asin,row.fnsku);row.costUsage=resolved.costKnown?resolved.costBasis:resolved.costReason;row.selectedCost=resolved.costKnown?resolved.cost:null;}
  return {name,cols:[c('account','حساب Amazon'),c('country','بلد الشراء'),c('foreignCurrency','عملة الشراء'),c('originTab','مصدر البلد'),c('sku','SKU'),c('sku_sahal','SKU داخلي'),c('fnsku','FNSKU'),c('asin','ASIN'),c('name','المنتج'),c('quantity','الكمية الافتتاحية','n'),c('orig_price','السعر الأصلي بالعملة الأجنبية','m'),c('discount_amount','قيمة الخصم بالعملة الأجنبية','m'),c('discount','نسبة الخصم (0–1)','n'),c('final_foreign','السعر الأجنبي بعد الخصم','m'),c('ex_rate','سعر الصرف','n'),c('price_egp','سعر الوحدة EGP','m'),c('tax','نسبة الضريبة (0–1)','n'),c('price_egp_tax','سعر الوحدة بعد الضريبة EGP','m'),c('total_tax','إجمالي السعر والضريبة EGP','m'),c('final_carrying','السعر بعد الحمل EGP','m'),c('total_shipping','الإجمالي والشحن EGP','m'),c('carrying','الشحن والحمل EGP','m'),c('office','المكتب EGP','m'),c('cost','Office Price في الشيت EGP','m'),c('price','السعر المرجعي في الشيت EGP','m'),c('costStatus','حالة التكلفة'),c('selectedCost','التكلفة المستخدمة EGP','m'),c('costUsage','مصدر التكلفة المستخدمة'),c('duplicate_reason','سبب التكرار في الشيت'),c('sheetAccount','الحساب في الشيت'),c('link','رابط المنتج','l'),c('sourceRow','صف Master','n'),c('costCapturedAt','آخر قراءة','d'),c('sourceLink','صف الشيت الأصلي','l')],rows:rows.map(r=>({...r,costStatus:r.costKnown?'متاحة':'ناقصة',sourceLink:r.sourceSheetId&&r.sourceRow?'https://docs.google.com/spreadsheets/d/'+r.sourceSheetId+'/edit#range='+encodeURIComponent("'"+r.sourceTab.replace(/'/g,"''")+"'!A"+r.sourceRow+':AC'+r.sourceRow):''}))};
 }
 if(['dashboard','forecast','goods'].includes(name)){
  if(['dashboard','forecast'].includes(name))finance(req);const {from,to}=dates(req.query),summary=await report(req.scope,name==='goods'?'goods':name==='forecast'?'forecast':'profit',from,to);summary.reviewActions=require('./review-actions').reviewActions(req.scope,summary);
  return {name,cols:[c('metric','البند'),c('group','القسم'),...summary.accounts.map(a=>c(a.id,a.name,'m')),c('total','الإجمالي','m')],rows:summary.rows.map(r=>({id:r.metric,metricKey:r.metric,metric:name==='forecast'&&r.metric==='Net Profit'?'ربح متوقع بالرسوم المسجلة':metrics.labels[r.metric]||r.metric,group:metrics.group(r.metric,name),total:r.total,...Object.fromEntries(r.byAccount.map(a=>[a.id,a.value]))})),summary};
 }
 if(name==='monthly'){
  finance(req);const data=logic.monthly(await store.derived(req.scope.names),'total');
  return {name,cols:[c('month','الشهر','d'),c('net','صافي المبيعات','m'),c('partial','حالة الفترة','s',{'true':'شهر جارٍ','false':'شهر مكتمل'})],rows:data.months.map(r=>({...r,id:r.month})),summary:{soFar:data.soFar}};
 }
 if(name==='transactions'){
  const rows=(await db.query("SELECT r.id,r.data FROM rows r WHERE "+filter.text+" AND r.kind='transactions' ORDER BY r.id DESC",filter.values)).rows;
  return {name,cols:[c('account','الحساب'),c('date','التاريخ','d'),c('type','النوع'),c('status','الحالة'),c('order','رقم الطلب'),c('sku','SKU'),c('description','الوصف'),c('total','الإجمالي','m')],rows:rows.map(r=>{const d=store.parse(r.data);return {id:r.id,account:d.account,date:logic.parseDate(d['date/time']||d['posted-date']||d.date),type:d.type||d['transaction-type'],status:d['transaction status'],order:d['order id']||d['order-id'],sku:d.sku,description:d.description,total:d.total??d.amount};})};
 }
 if(name==='uploads')return {name,cols:[c('at','تاريخ الرفع','d'),c('account','الحساب'),c('filename','الملف'),c('kind','نوع التقرير'),c('user','المستخدم'),c('added','جديد','n'),c('updated','محدّث','n'),c('unchanged','دون تغيير','n'),c('period','فترة التقرير')],rows:(await db.query('SELECT r.*,a.name account FROM uploads r LEFT JOIN amazon_accounts a ON a.id=r.account_id WHERE '+filter.text+' ORDER BY r.id DESC',filter.values)).rows};
 if(name==='users'){
  owner(req);return {name,cols:[c('name','الاسم'),c('username','اسم المستخدم أو البريد'),c('role','الدور','s',{owner:'مالك النظام',member:'عضو'}),c('active','مفعّل','s',{'true':'مفعّل','false':'بانتظار التفعيل'}),c('canDashboard','المالية','s',{'true':'مسموحة','false':'غير مسموحة'})],rows:(await db.query('SELECT * FROM users ORDER BY id')).rows.map(auth.publicUser)};
 }
 if(name==='sync-jobs')return {name,cols:[c('id','المهمة','n'),c('type','النوع'),c('account','النطاق'),c('status','الحالة'),c('created_at','وقت الطلب','d'),c('started_at','بدء التنفيذ','d'),c('finished_at','الانتهاء','d'),c('error','تفاصيل الخطأ')],rows:(await db.query("SELECT r.*,COALESCE(a.name,'كل الحسابات') account FROM jobs r LEFT JOIN amazon_accounts a ON a.id=r.account_id WHERE "+filter.text+' ORDER BY r.id DESC',filter.values)).rows};
 if(name==='sync-logs')return {name,cols:[c('at','التوقيت','d'),c('account','الحساب'),c('run_id','دورة المزامنة','n'),c('result','النتيجة'),c('text','التفاصيل')],rows:(await db.query("SELECT l.id,l.at,l.account,l.run_id,l.text,CASE WHEN l.ok=1 THEN 'نجاح' ELSE 'خطأ' END result FROM sync_logs l JOIN sync_runs r ON r.id=l.run_id WHERE r.workspace_id=$1 AND (l.account=ANY($2::text[]) OR (l.account='' AND $3::boolean)) ORDER BY l.id DESC",[req.scope.workspace.id,req.scope.names,!req.scope.account])).rows};
 if(name==='notifications'){
  const p=filter.values.length;
  return {name,cols:[c('at','التوقيت','d'),c('account','الحساب'),c('kind','النوع'),c('title','الإشعار'),c('readStatus','حالة القراءة')],rows:(await db.query(`SELECT r.id,r.at,r.account,r.kind,r.title,CASE WHEN EXISTS(SELECT 1 FROM notification_reads n WHERE n.notification_id=r.id AND n.user_id=$${p+1}) THEN 'مقروء' ELSE 'غير مقروء' END "readStatus" FROM notifications r WHERE ${filter.text} ORDER BY r.id DESC`,[...filter.values,req.user.id])).rows};
 }
 if(name==='unreimbursed'){
  // Everything lost, damaged or refunded without the item, that Amazon has not reimbursed yet.
  const derived=await store.derived(req.scope.names);let cached=derivedViews.get(derived);if(!cached){cached=new Map();derivedViews.set(derived,cached);}
  const key='unreimbursed|'+req.scope.workspace.id;if(cached.has(key))return cached.get(key);
  const accountId=name=>req.scope.accounts.find(a=>a.name===name)?.id||'all';
  const rows=require('@axel/domain/src/claims').unreimbursed(derived).map(r=>({...r,link:'#'+r.source+'?'+new URLSearchParams({workspace:req.scope.workspace.id,account:accountId(r.account),filters:JSON.stringify({match:'all',rules:[{field:r.filter.field,op:'eq',value:r.filter.value}]})})}));
  const types=[...new Set(rows.map(r=>r.type))].map(type=>{const part=rows.filter(r=>r.type===type);return {type,cases:part.length,units:part.reduce((n,r)=>n+r.qty,0),value:Math.round(part.reduce((n,r)=>n+(r.value||0),0)*100)/100,unknownValue:part.filter(r=>r.value===null).length,openNow:part.filter(r=>r.status==='افتح حالة').length};});
  const data={name,sourceViews:'unreimbursed',cols:[c('type','النوع'),c('status','المطلوب'),c('account','الحساب'),c('date','التاريخ','d'),c('ageDays','من كام يوم','n'),c('reference','الطلب / الشحنة'),c('sku','SKU'),c('asin','ASIN'),c('name','المنتج'),c('qty','وحدات بدون تعويض','n'),c('unitCost','تكلفة الوحدة','m'),c('value','القيمة بالتكلفة','m'),c('reimbursedQty','اتعوّض منها','n'),c('reimbursedAmount','مبلغ اتعوّض','m'),c('detail','التفاصيل'),c('link','فتح السجل','l')],
   rows,summary:{unreimbursed:true,types,total:{cases:rows.length,units:rows.reduce((n,r)=>n+r.qty,0),value:Math.round(rows.reduce((n,r)=>n+(r.value||0),0)*100)/100,unknownValue:rows.filter(r=>r.value===null).length,openNow:rows.filter(r=>r.status==='افتح حالة').length}}};
  cached.set(key,data);return data;
 }
 const view=views[name];if(!view)throw fail(404,'الجدول غير موجود');
 const derived=await store.derived(req.scope.names);
 let cached=derivedViews.get(derived);if(!cached){cached=new Map();derivedViews.set(derived,cached);}
 if(cached.has(name))return cached.get(name);
 let rows=await view.rows(derived);let cols=view.cols;
 if(name==='refunds')rows=rows.map(r=>require('./cost-presentation').present(name,r));
 if(['inventory','orders','shipments','returns','claims','losses','reimbursements','removals'].includes(name)){
  cols=[...cols,c('costStatus','حالة تكلفة المنتج'),c('costReason','سبب نقص التكلفة'),c('identifierBasis','مطابقة أكواد المنتج')];rows=rows.map(r=>require('./cost-presentation').present(name,r));if(name==='orders'){cols.push(c('costBasis','أساس التكلفة'),c('salesStatus','حالة مبلغ البيع'),c('activityStatus','حالة الإلغاء'),c('itemStatus','حالة شحن البند'),c('priceStatus','حالة السعر'),c('priceReason','توضيح السعر'),c('referenceUnitPrice','سعر الوحدة المرجعي · Amazon','m'),c('estimatedItemPrice','قيمة تقديرية للبند · ليست بيعًا مؤكدًا','m'),c('salesChannel','قناة البيع'),c('salesTreatment','احتساب المبيعات','s',require('@axel/domain/src/order-sales').labels),c('salesReason','سبب الاحتساب / الاستبعاد'),c('saleUnitPrice','سعر بيع الوحدة · Amazon','m'),c('salesSource','مصدر مبلغ البيع'),c('removalLinkStatus','ربط المسحوبات'),c('removalReference','أمر السحب المرتبط'));rows=rows.map(row=>({...row,activityStatus:row.cancelled?'ملغى':'غير ملغى'}));}
 }
 if(['inventory','reorder'].includes(name)){cols=[...cols,c('costBasis','مصدر التكلفة المستخدمة'),c('costCountries','تكاليف بلدان الشراء · EGP')];}
 if(['claims','removals'].includes(name)&&!cols.some(c=>c.k==='account'))cols=[c('account','الحساب'),...cols];
 if(name==='claims'&&!cols.some(c=>c.k==='sku'))cols=[...cols,c('sku','SKU')];
 cols=[...cols,{k:'recordId',label:'معرّف السجل',t:'s',defaultHidden:true,searchable:false}];rows=rows.map(r=>({...r,recordId:String(r.id)}));
 const data={name,cols,rows};cached.set(name,data);return data;
}
module.exports={load};


