const {isSale,needsReview}=require('@axel/domain/src/order-sales');
const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const scopes=require('../workspaces/repository');
const {dates}=require('./service');
const {finance}=require('../../services/http');
const c=(k,label,t='s')=>({k,label,t});
async function load(req){
 finance(req);
 const {from,to}=dates(req.query),d=await store.derived(req.scope.names),rows=[];
 const connection=await require('../../integrations/google-sheets').connection(req.scope.workspace.id);
 const sheetLink=connection.sheetId?'https://docs.google.com/spreadsheets/d/'+connection.sheetId+'/edit':'';
 const period={field:'date',op:'between',value:from,to};
 const href=(page,account,rules=[],extra={})=>'#'+page+'?'+new URLSearchParams({workspace:req.scope.workspace.id,account:req.scope.accounts.find(a=>a.name===account)?.id||'all',...(rules.length?{filters:JSON.stringify({match:'all',rules})}:{}),...extra});
 const inRange=r=>r.date&&r.date>=from&&r.date<=to;
 // ASIN and product name for any SKU: the record itself first, then Amazon's own data (stock, orders, listings).
 const known=new Map();
 for(const r of [...d.inventory,...d.orders,...d.returns,...d.shipments,...d.reimbursements])if(r.sku&&(r.asin||r.name||r.title)){const k=r.account+'::'+r.sku,x=known.get(k)||{};known.set(k,{asin:x.asin||r.asin||'',name:x.name||r.name||r.title||''});}
 const info=(account,sku,asin,name)=>{const x=known.get(account+'::'+sku)||{};return {asin:asin||x.asin||'',name:name||x.name||''};};
 const ACCOUNT_LEVEL='على مستوى الحساب';
 function addGroups(source,issue,records,condition,{current=false,fix='أكمل ASIN وحساب Amazon وتكلفة Office Price المؤكدة في الشيت ثم حدّث المنتجات.',filters=[]}={}){
  const groups=new Map();
  for(const r of records){if(!condition(r)||!current&&!inRange(r))continue;const key=r.account+'::'+(r.sku||'');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
  for(const group of groups.values()){
   const first=group[0],sku=first.sku||'',rules=[...(current?[]:[period]),...filters,...(sku?[{field:'sku',op:'eq',value:sku}]:[])];
   const p=info(first.account,sku,first.asin,first.name||first.title);
   rows.push({id:issue+':'+first.account+':'+sku,issue,account:first.account,sku,asin:p.asin,name:p.name,reason:first.costReason||(issue==='حالة بيع تحتاج مراجعة'?first.salesReason:issue==='مبلغ بيع ناقص'?(first.priceReason||'Amazon لم يرسل مبلغ البند بعد'):issue==='كمية طلب غير صالحة'?'كمية البند غير مسجلة في بيانات Amazon':''),count:group.length,period:current?'لقطة حالية':from+' → '+to,impact:source==='inventory'?'قيمة المخزون غير مكتملة':source==='shipments'?'قيمة الشحنات غير مكتملة':'أحد مكونات الحساب المالي غير مكتمل',fix,recordsLink:href(source,first.account,rules),sourceLink:['مبلغ بيع ناقص','كمية طلب غير صالحة','حالة بيع تحتاج مراجعة'].includes(issue)?href('sync',first.account):sheetLink||href('sheet-costs',first.account)});
  }
 }
 addGroups('orders','تكلفة طلب ناقصة',d.orders,r=>isSale(r)&&!r.productFound&&r.qty!==0,{filters:[{field:'costStatus',op:'eq',value:'ناقصة'},{field:'salesTreatment',op:'eq',value:'sale'}]});
 addGroups('orders','مبلغ بيع ناقص',d.orders,r=>isSale(r)&&r.salesKnown===false,{fix:'راجع مصدر الطلب؛ يعيد النظام فحص تفاصيل البنود المشحونة ذات المبلغ الناقص تلقائيًا كل 15 دقيقة. لا يُحسب المبلغ الفارغ صفرًا.',filters:[{field:'salesStatus',op:'eq',value:'ناقصة'},{field:'salesTreatment',op:'eq',value:'sale'}]});
 addGroups('orders','حالة بيع تحتاج مراجعة',d.orders,needsReview,{fix:'راجع حالة الطلب وحالة البند في تقرير Amazon؛ لا يمكن تأكيد المبيعات من حالة غير معروفة.',filters:[{field:'salesTreatment',op:'eq',value:'review'}]});
 addGroups('orders','كمية طلب غير صالحة',d.orders,r=>isSale(r)&&r.quantityKnown===false,{fix:'راجع كمية بند الطلب في تقرير Amazon وأعد استيراده.'});
 addGroups('inventory','مخزون بدون تكلفة',d.inventory,r=>r.stock>0&&r.costKnown===false,{current:true,filters:[{field:'costStatus',op:'eq',value:'ناقصة'},{field:'stock',op:'gt',value:0}]});
 addGroups('returns','تكلفة مرتجع ناقصة',d.returns,r=>r.qty>0&&r.costKnown===false,{filters:[{field:'costStatus',op:'eq',value:'ناقصة'}]});
 addGroups('reimbursements','تكلفة تعويض نقدي ناقصة',d.reimbursements,r=>r.impact&&(r.cashQty??r.qty)>0&&!r.productFound,{filters:[{field:'costStatus',op:'eq',value:'ناقصة'}]});
 addGroups('shipments','تكلفة شحنة ناقصة',d.shipments,r=>r.shipped>0&&r.costKnown===false,{filters:[{field:'costStatus',op:'eq',value:'ناقصة'}]});
 const f=scopes.where(req.scope),products=(await db.query("SELECT data FROM rows WHERE kind='product' AND "+f.text,f.values)).rows.map(r=>store.parse(r.data));
 for(const p of products.filter(p=>p.costKnown===false)){const x=info(p.account,p.sku,p.asin,p.name);rows.push({id:'sheet:'+p.account+':'+p.sourceRow,issue:'تكلفة ناقصة في الشيت',account:p.account,sku:p.sku,asin:x.asin,name:x.name,
  reason:(p.costReason||'خانة Office Price فارغة أو غير رقمية')+(p.sourceRow?' · صف '+p.sourceRow+(p.sourceTab?' في '+p.sourceTab:''):'')+(!p.asin&&x.asin?' · ASIN من بيانات Amazon لأنه غير مسجل في الشيت':''),count:1,period:'مرجع التكلفة الحالي',impact:'لن تُستخدم كتكلفة مؤكدة',fix:'أكمل Office Price في الصف الأصلي ثم حدّث من Google.',recordsLink:href('sheet-costs',p.account,[{field:'costStatus',op:'eq',value:'ناقصة'}]),sourceLink:p.sourceSheetId&&p.sourceRow?'https://docs.google.com/spreadsheets/d/'+p.sourceSheetId+'/edit#range='+encodeURIComponent("'"+p.sourceTab.replace(/'/g,"''")+"'!P"+p.sourceRow):''});}
 const duplicates=new Map();for(const p of products){if(!p.asin)continue;const key=p.account+'::'+p.asin;if(!duplicates.has(key))duplicates.set(key,[]);duplicates.get(key).push(p);}
 for(const group of duplicates.values())if(new Set(group.filter(r=>r.costKnown!==false&&r.cost!=null).map(r=>r.cost)).size>1&&!require('@axel/domain/src/cost-reference').createCostReference(group,[],(d.costPolicies||[]).filter(r=>r.account===group[0].account))('',group[0].asin).costKnown){const p=group[0],costs=group.filter(r=>r.costKnown!==false&&r.cost!=null).map(r=>(r.country||'بدون بلد')+' '+r.cost+(r.sku?' ('+r.sku+')':''));rows.push({id:'duplicate:'+p.account+':'+p.asin,issue:'تكاليف متعارضة لنفس ASIN',account:p.account,sku:[...new Set(group.map(r=>r.sku).filter(Boolean))].join('، '),asin:p.asin,name:info(p.account,p.sku,p.asin,p.name).name,reason:'تكاليف مختلفة لنفس ASIN: '+costs.join(' · '),count:group.length,period:'مرجع التكلفة الحالي',impact:'التكلفة الحالية غير معتمدة حتى حسم التعارض',fix:'افتح تكاليف البلدان للمنتج واختر بلد التكلفة أو تكلفة يدوية معتمدة.',recordsLink:href('sheet-costs',p.account,[{field:'asin',op:'eq',value:p.asin}]),sourceLink:sheetLink||href('sheet-costs',p.account,[{field:'asin',op:'eq',value:p.asin}])});}
 for(const account of req.scope.accounts){const coverage=await store.financialCoverage(account.name,from,to);if(!coverage.complete)rows.push({id:'fees:'+account.id,issue:'تسويات Amazon غير مكتملة',account:account.name,sku:ACCOUNT_LEVEL,asin:ACCOUNT_LEVEL,name:ACCOUNT_LEVEL,
  reason:'فترة بدون تسوية ولا معاملات Finances API: '+(coverage.gaps||[]).map(g=>g.from.slice(0,10)+' → '+new Date(Date.parse(g.to)-1).toISOString().slice(0,10)).join('، ')+(coverage.apiThrough&&(coverage.gaps||[]).every(g=>g.from>=coverage.apiThrough.slice(0,10))?' (آخر 48 ساعة؛ تكتمل تلقائيًا)':''),count:coverage.gaps?.length||1,period:from+' → '+to,impact:'صافي الربح غير معتمد',fix:'الفترات غير المغطاة بتسوية أو بمعاملات Finances API: '+(coverage.gaps||[]).map(g=>g.from.slice(0,10)+' → '+new Date(Date.parse(g.to)-1).toISOString().slice(0,10)).join('، ')+(coverage.apiThrough?'. Finances API مكتملة حتى '+coverage.apiThrough.slice(0,16).replace('T',' ')+' UTC؛ آخر 48 ساعة تُستكمل تلقائيًا لأن Amazon تؤخر أحداث الطلبات حتى يومين.':'. فعّل صلاحية Finance and Accounting أو استكمل تقارير التسوية.'),recordsLink:href('transactions',account.name),sourceLink:href('sync',account.name)});}
 for(const issue of require('@axel/domain/src/lifecycle').financialIssues(d,from,to)){const x=info(issue.account,issue.sku,issue.asin);rows.push({id:'lifecycle:'+issue.source+':'+issue.id+':'+issue.reason,issue:issue.reason,account:issue.account,sku:issue.sku||'',asin:x.asin,name:x.name,reason:issue.orderId?'الطلب '+issue.orderId:'',count:1,period:issue.source==='removals'?'إعدام غير مسوّى حتى نهاية الفترة':from+' → '+to,impact:'صافي الربح غير معتمد',fix:issue.fix,recordsLink:href(issue.source,issue.account,[{field:'recordId',op:'eq',value:String(issue.id)}]),sourceLink:href('transactions',issue.account)});}
 const apiPending=(await db.query('SELECT p.order_id,p.error,p.payload,a.name FROM amazon_order_snapshots p JOIN amazon_accounts a ON a.id=p.account_id WHERE p.error IS NOT NULL AND a.id=ANY($1::uuid[])',[req.scope.accounts.map(a=>a.id)])).rows;
 for(const p of apiPending){const lines=store.parse(p.payload)||[],sku=[...new Set(lines.map(l=>l.sku).filter(Boolean))].join('، '),first=lines[0]||{},x=info(p.name,first.sku,first.asin,first['product-name']);rows.push({id:'orders-api:'+p.name+':'+p.order_id,issue:'مطابقة Orders API تحتاج مراجعة',account:p.name,sku,asin:x.asin,name:x.name,count:1,period:'آخر لقطة API غير مطابقة',reason:p.error,impact:'تحديث الطلب متوقف لمنع التكرار؛ الربح غير معتمد',fix:'راجع بنود الطلب وأكوادها في المصدر. يعيد النظام المطابقة تلقائيًا بعد تصحيح البيانات.',recordsLink:href('orders',p.name,[{field:'orderId',op:'eq',value:p.order_id}]),sourceLink:href('sync',p.name)});}
 const historyFrom=[...d.orders,...d.returns,...d.reimbursements,...d.shipments].map(r=>r.date).filter(Boolean).sort()[0]||from;
 return {name:'data-quality',sourceViews:['dashboard','inventory','shipments'],cols:[c('issue','المعلومة المطلوبة'),c('account','الحساب'),c('asin','ASIN'),c('sku','SKU'),c('name','المنتج'),c('reason','السبب / التفاصيل'),c('count','السجلات المتأثرة','n'),c('period','الفترة'),c('impact','التأثير'),c('fix','المطلوب لاستكمالها'),c('recordsLink','فتح السجلات','l'),c('sourceLink','المصدر / الاستكمال','l')],rows,summary:{from,to,quality:true,historyFrom}};
}
module.exports={load};
