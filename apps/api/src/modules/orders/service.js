const {isSale,needsReview,labels:salesLabels}=require('@axel/domain/src/order-sales');
const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const scopes=require('../workspaces/repository');
const{present}=require('../reports/cost-presentation');
const{numeric}=require('../reports/filtering');
const{fail}=require('../../services/http');
const logic=require('@axel/domain');
const {orderEconomics}=require('@axel/domain/src/order-economics');
const orderHistory=require('../../repositories/order-history.repository');
const clean=value=>String(value??'').trim();
const fields=(row,keys)=>Object.fromEntries(keys.map(key=>[key,row[key]??null]));
const completeSum=(rows,key)=>{if(!rows.every(row=>typeof row[key]==='number'&&Number.isFinite(row[key])))return null;const scale=key==='qty'?1e6:100;return Math.round((rows.reduce((total,row)=>total+row[key],0)+Number.EPSILON)*scale)/scale;};
// Amazon posts an order's money when it ships, and Finances API sees it up to 48 hours later. An order bought
// within 3 days of what Finances API has fully read (or after it) is still in its open financial cycle.
const OPEN_CYCLE_DAYS=3;
function paymentOpen(coverage,items){
 const date=items.map(i=>i.date).filter(Boolean).sort().pop();if(!date)return false;
 if(!coverage?.through)return Date.now()-Date.parse(date)<(OPEN_CYCLE_DAYS+2)*86400000;
 return Date.parse(date)>=Date.parse(coverage.through)-OPEN_CYCLE_DAYS*86400000;
}
// Fees Amazon will take on this order but has not posted yet (see logic expectedOrderFees).
function expectedFees(d,account,orderId){const rows=(d.expenses||[]).filter(e=>e.source==='estimate'&&e.account===account&&e.orderId===orderId);return rows.length?Math.round(rows.reduce((n,e)=>n+e.amount,0)*100)/100:null;}
async function buildDetail(req){
 const id=clean(req.params.id);if(!id||id.length>200||/[\u0000-\u001f]/.test(id))throw fail(400,'رقم الطلب غير صالح');
 const filter=scopes.where(req.scope,'r'),p=filter.values.length;
 const sourceRows=(await db.query("SELECT r.id,r.account_id,r.data FROM rows r WHERE "+filter.text+" AND r.kind='orders' AND r.data->>'amazon-order-id'=$"+(p+1)+' ORDER BY r.id',[...filter.values,id])).rows;
 if(!sourceRows.length)throw fail(404,'الطلب غير موجود في الحساب أو مساحة العمل المختارة');
 const accounts=[...new Set(sourceRows.map(row=>row.account_id))];if(accounts.length!==1)throw fail(409,'رقم الطلب موجود بأكثر من حساب؛ اختر حساب Amazon أولًا');
 const account=req.scope.accounts.find(account=>account.id===accounts[0]);if(!account)throw fail(404,'الطلب غير متاح في النطاق المختار');
 const d=await store.derived(req.scope.names),ids=new Set(sourceRows.map(row=>row.id)),originals=new Map(sourceRows.map(row=>[row.id,store.parse(row.data)]));
 const inferredCurrency=['Amazon.eg','ARBP9OOSHTCHU','EG'].includes(account.marketplace)?'EGP':null;
 const items=d.orders.filter(row=>ids.has(row.id)&&row.account===account.name).map(row=>{
  const raw=originals.get(row.id),item=present('orders',row),quantity=numeric(raw.quantity),reportedCurrency=clean(raw.currency).toUpperCase();
  return {...fields(item,['id','date','orderId','sku','asin','name','status','unitCost','costStatus','costBasis','costFrozen','cancelled','salesIncluded','salesTreatment','salesReason','salesChannel','itemStatus','saleUnitPrice','salesSource','referenceUnitPrice','estimatedItemPrice','priceStatus','priceReason','removalReference','removalRecordIds','removalLinkStatus','city','state']),salesTreatmentLabel:row.salesTreatmentLabel||salesLabels[row.salesTreatment],qty:quantity!==null&&quantity>=0?quantity:null,itemPrice:numeric(raw['item-price']),totalCost:quantity!==null&&quantity>=0&&item.unitCost!==null?quantity*item.unitCost:null,currency:/^[A-Z]{3}$/.test(reportedCurrency)?reportedCurrency:inferredCurrency,currencyInferred:!/^[A-Z]{3}$/.test(reportedCurrency)&&!!inferredCurrency,updatedAt:clean(raw['last-updated-date'])||null,fulfillment:clean(raw['fulfillment-channel'])||null,shippingPrice:numeric(raw['shipping-price']),itemTax:numeric(raw['item-tax']),shippingTax:numeric(raw['shipping-tax']),promotionDiscount:numeric(raw['item-promotion-discount'])};
 });
 if(!items.length)throw fail(404,'لا توجد بنود متاحة لهذا الطلب');
 const linked=(await db.query(`SELECT id,kind,data FROM rows WHERE workspace_id=$1 AND account_id=$2 AND (
 (kind='returns' AND data->>'order-id'=$3) OR
 (kind='reimbursements' AND (data->>'amazon-order-id'=$3 OR id=ANY($4::bigint[]))) OR
 (kind='transactions' AND COALESCE(NULLIF(data->>'order id',''),NULLIF(data->>'order-id',''),data->>'amazon-order-id')=$3) OR
 (kind='ledger' AND data->>'reference id'=$3)) ORDER BY id`,[req.scope.workspace.id,account.id,id,d.reimbursements.filter(r=>r.account===account.name&&r.orderId===id).map(r=>r.id)])).rows;
 const linkedById=new Map(linked.map(row=>[row.id,{...row,data:store.parse(row.data)}])),linkedIds=kind=>new Set(linked.filter(row=>row.kind===kind).map(row=>row.id));
 const returnIds=linkedIds('returns'),reimbursementIds=linkedIds('reimbursements'),ledgerIds=linkedIds('ledger');
 const returns=d.returns.filter(row=>returnIds.has(row.id)&&row.account===account.name&&row.orderId===id).map(row=>fields(present('returns',row),['id','date','orderId','sku','asin','name','qty','disposition','reason','category','stockAction','returnedCost','costStatus','comments','claim','reimbStatus','reimbursement','reimbursedQty','reimbursementLink','reimbursementIds']));
 const reimbursements=d.reimbursements.filter(row=>reimbursementIds.has(row.id)&&row.account===account.name&&row.orderId===id).map(row=>{const raw=linkedById.get(row.id).data;return{...fields(present('reimbursements',row),['id','date','orderId','sku','reimbursementId','caseId','reason','qty','productCost','costStatus','costFrozen','originalReimbursementId','cashQty','inventoryQty','returnLinkStatus']),amount:numeric(raw['amount-total']),currency:clean(raw['currency-unit'])||null};});
 const transactions=linked.filter(row=>row.kind==='transactions').map(row=>{const raw=store.parse(row.data);return{id:row.id,date:logic.parseDate(raw['date/time']||raw['posted-date']||raw.date),type:clean(raw.type||raw['transaction-type']),sku:clean(raw.sku),description:clean(raw.description),total:numeric(raw.total??raw.amount),currency:clean(raw.currency||raw['currency-unit'])||null,source:clean(raw.source)||'تقرير معاملات مستورد',settlementId:clean(raw['settlement id']||raw['settlement-id'])||null};});
 const ledger=d.ledger.filter(row=>ledgerIds.has(row.id)&&row.account===account.name).map(row=>fields(row,['id','date','sku','fnsku','event','eventAr','qty','disposition','fc','reference','reasonAr']));
 const active=items.filter(isSale),review=items.some(needsReview),currencies=[...new Set(items.map(item=>item.currency))],salesCurrency=currencies.length===1&&currencies[0]?currencies[0]:null;
 const derivedReturns=d.returns.filter(row=>returnIds.has(row.id)&&row.account===account.name&&row.orderId===id);
 const derivedReimbursements=d.reimbursements.filter(row=>reimbursementIds.has(row.id)&&row.account===account.name&&row.orderId===id);
 const financeTransactions=await require('../../integrations/finances-sync').forOrder(account.id,id);
 // Free replacement units Amazon shipped for this order, and the original order when this one is a replacement.
 const replacements=d.orders.filter(row=>row.replacementOf===id&&row.account===account.name&&isSale(row)).map(row=>{const shown=present('orders',row);return {orderId:row.orderId,date:row.date,sku:row.sku,qty:row.qty,totalCost:shown.totalCost};});
 const replacementOf=d.orders.find(row=>ids.has(row.id)&&row.replacementOf)?.replacementOf||null;
 const economics=orderEconomics({items:items.map(item=>({active:isSale(item),qty:item.qty,itemPrice:item.itemPrice,totalCost:item.totalCost})),transactions:linked.filter(row=>row.kind==='transactions').map(row=>linkedById.get(row.id).data),returns:derivedReturns,reimbursements:derivedReimbursements,refunds:(d.refunds||[]).filter(row=>row.orderId===id&&row.account===account.name),finances:financeTransactions,replacements,paymentOpen:paymentOpen(d.financeCoverage?.[account.name],items),refundOpen:paymentOpen(d.financeCoverage?.[account.name],derivedReturns),expectedFees:expectedFees(d,account.name,id)});
 if(replacementOf)economics.notes.unshift('هذا طلب استبدال مجاني للطلب '+replacementOf+'؛ لا يوجد مبلغ بيع، وتكلفة الوحدة البديلة تظهر أيضًا في حساب الطلب الأصلي');
 if(review)economics.missing.push('بنود الطلب تحتاج مراجعة الاعتراف بالبيع'),economics.complete=false;
 if(salesCurrency&&salesCurrency!=='EGP')economics.missing.push('عملة الطلب ليست جنيهًا مصريًا'),economics.complete=false;
 const history=(await orderHistory.list(account.id,id)).map(event=>({...event,changes:store.parse(event.changes)}));
 const describe=change=>change.before===null?`${change.label}: ${change.after}`:`${change.label} من ${change.before??'—'} إلى ${change.after??'—'}`;
 const financeStatus={DEFERRED:'مؤجّل',RELEASED:'مصروف',DEFERRED_RELEASED:'مؤجّل ثم صُرف'};
 const timeline=[...financeTransactions.map(r=>({kind:'finance',date:r.postedAt,title:'معاملة مالية · '+(r.description||r.type)+' · '+(financeStatus[r.status]||r.status)+' · صافي '+r.total+' '+r.currency,reference:r.transactionId})),...history.map(event=>({kind:'change',date:event.amazon_time||event.recorded_at,title:event.change_type==='created'?'أول تسجيل في السيستم · '+event.source:event.changes.map(describe).join('، '),reference:event.sku||''})),...items.filter(item=>item.date).map(item=>({kind:'order',date:item.date,title:'تسجيل بند الطلب',reference:item.sku})),...returns.map(row=>({kind:'return',date:row.date,title:'مرتجع مسجّل',reference:row.sku})),...reimbursements.map(row=>({kind:'reimbursement',date:row.date,title:'تعويض مسجّل',reference:row.reimbursementId})),...ledger.map(row=>({kind:'ledger',date:row.date,title:row.eventAr||row.event||'حركة مخزون',reference:row.sku})),...transactions.map(row=>({kind:'transaction',date:row.date,title:'معاملة مسجّلة · '+row.type,reference:row.settlementId||row.sku||String(row.id)}))].sort((a,b)=>(a.date||'').localeCompare(b.date||'')||a.kind.localeCompare(b.kind));
 return {order:{id,replacementOf,replacements:replacements.map(r=>r.orderId),account:fields(account,['id','name','marketplace']),workspaceId:req.scope.workspace.id,dates:[...new Set(items.map(item=>item.date).filter(Boolean))].sort(),statuses:[...new Set(items.map(item=>item.status).filter(Boolean))],fulfillment:[...new Set(items.map(item=>item.fulfillment).filter(Boolean))],cities:[...new Set(items.map(item=>item.city).filter(Boolean))]},summary:{lineCount:items.length,units:completeSum(items,'qty'),activeLineCount:active.length,cancelledLineCount:items.filter(i=>i.cancelled).length,excludedLineCount:items.length-active.length,salesRecognitionIssues:items.filter(needsReview).length,recordedItemsValue:salesCurrency?completeSum(items,'itemPrice'):null,activeItemsValue:!review&&salesCurrency?completeSum(active,'itemPrice'):null,salesCurrency,currencyInferred:items.some(item=>item.currencyInferred),activeProductCost:review?null:completeSum(active,'totalCost'),costCurrency:'EGP',missingCostLines:active.filter(item=>item.totalCost===null).length,returnsCount:returns.length,reimbursementsCount:reimbursements.length,transactionsCount:transactions.length},economics,history,financeTransactions,items,returns,reimbursements,transactions,ledger,timeline,sources:await require('../../services/source-freshness').read({...req.scope,names:[account.name]},'dashboard')};
}
async function detail(req){
 for(let attempt=0;attempt<3;attempt++){
  const before=(await db.query('SELECT version FROM data_revision WHERE id=1')).rows[0].version;
  const result=await buildDetail(req);
  const after=(await db.query('SELECT version FROM data_revision WHERE id=1')).rows[0].version;
  if(before===after)return {...result,dataVersion:after,loadedAt:new Date().toISOString()};
 }
 throw fail(409,'بيانات الطلب تتغير أثناء المزامنة؛ أعد المحاولة لعرض نسخة متسقة');
}
module.exports={detail};
