// Finances API v2024-06-19 listTransactions -> one flat record per transaction.
// Amazon does not enumerate breakdownType, so totalAmount is the authoritative net; breakdown leaves are
// grouped by their top-level ancestor and the groups must add up to the total, or the record is flagged.
const text=v=>String(v??'').trim();
const number=v=>v!==null&&v!==undefined&&text(v)!==''&&Number.isFinite(Number(v))?Number(v):null;
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
// Names seen in real Amazon.eg responses (Nov 2026): Expenses > AmazonFees > Commission > Base|Tax, etc.
// VAT on a fee is part of that fee's cost, so Base and Tax leaves are labelled by their parent.
const LABELS={Commission:'عمولة البيع',ReferralFee:'عمولة البيع',FBAPerUnitFulfillmentFee:'رسوم FBA والشحن',FBAWeightBasedFee:'رسوم FBA والشحن',FBAPerOrderFulfillmentFee:'رسوم FBA والشحن',FulfillmentFee:'رسوم FBA والشحن',FBAFees:'رسوم FBA والشحن',ShippingChargeback:'رسوم الشحن',ShippingHB:'رسوم الشحن',CODChargeback:'رسوم الدفع عند الاستلام',CODFee:'رسوم الدفع عند الاستلام',RefundCommission:'رسوم إدارة الاسترداد',AmazonFees:'رسوم أمازون',VariableClosingFee:'رسوم إغلاق',FixedClosingFee:'رسوم إغلاق',DigitalServicesFee:'رسوم خدمات رقمية',AdvertisingFee:'الإعلانات',StorageBillingFee:'التخزين الشهري',LongTermStorageFee:'التخزين طويل المدى',FBARemovalFee:'رسوم السحب',Other:'مبالغ أخرى'};
const compact=v=>text(v).replace(/[\s_-]/g,'');
const label=type=>LABELS[compact(type)]||text(type)||'رسوم غير مسمّاة';
const PARTS=new Set(['Base','Tax']);
const nameOf=path=>[...path].reverse().find(p=>!PARTS.has(p))||path.at(-1)||'';
// Same grouping as settlement lines: promotions reduce the order value; "Other" under Sales is shown with the fees.
function group(path){
 const top=path[0]||'';
 if(path.some(p=>/promo/i.test(p)))return 'charges';
 if(/tax/i.test(top))return 'tax';
 if(/sales/i.test(top))return /^other$/i.test(nameOf(path))?'fees':'charges';
 return 'fees';
}
function leaves(nodes,path=[],out=[]){
 for(const node of Array.isArray(nodes)?nodes:[]){
  const type=text(node?.breakdownType),next=[...path,type];
  if(Array.isArray(node?.breakdowns)&&node.breakdowns.length)leaves(node.breakdowns,next,out);
  else{const amount=number(node?.breakdownAmount?.currencyAmount);if(amount===null)throw Error('مبلغ غير صالح في تفاصيل معاملة Finances API');out.push({path:next,type,amount,currency:text(node?.breakdownAmount?.currencyCode)});}
 }
 return out;
}
const related=(tx,name)=>(Array.isArray(tx.relatedIdentifiers)?tx.relatedIdentifiers:[]).filter(r=>r?.relatedIdentifierName===name).map(r=>text(r.relatedIdentifierValue)).filter(Boolean);
function normalizeTransaction(tx,marketplace){
 const id=text(tx?.transactionId);if(!id)throw Error('معاملة Finances API بدون معرّف');
 const total=number(tx.totalAmount?.currencyAmount),currency=text(tx.totalAmount?.currencyCode);
 if(total===null||!currency)throw Error('معاملة Finances API بدون إجمالي صالح');
 const posted=Date.parse(text(tx.postedDate));if(!Number.isFinite(posted))throw Error('تاريخ معاملة Finances API غير صالح');
 const txMarket=text(tx.marketplaceDetails?.marketplaceId||tx.sellingPartnerMetadata?.marketplaceId);
 if(marketplace&&txMarket&&txMarket!==marketplace)return null;
 const parts=leaves(tx.breakdowns);
 if(parts.some(p=>p.currency&&p.currency!==currency))throw Error('عملات مختلفة داخل معاملة Finances API');
 const sums={charges:0,tax:0,fees:0},fees=new Map();
 for(const p of parts){const g=group(p.path);sums[g]+=p.amount;if(g==='fees'){const l=label(nameOf(p.path));fees.set(l,(fees.get(l)||0)+p.amount);}}
 const skus=[];
 for(const item of Array.isArray(tx.items)?tx.items:[])for(const c of Array.isArray(item?.contexts)?item.contexts:[])if(text(c?.sku)||text(c?.asin))skus.push({sku:text(c.sku),asin:text(c.asin),qty:number(c.quantityShipped)});
 const status=text(tx.transactionStatus).toUpperCase();
 return {
  transactionId:id,
  orderId:related(tx,'ORDER_ID')[0]||null,
  type:text(tx.transactionType),
  status:['DEFERRED','RELEASED','DEFERRED_RELEASED'].includes(status)?status:status||'UNKNOWN',
  description:text(tx.description),
  postedAt:new Date(posted).toISOString(),
  total:r2(total),currency,
  charges:r2(sums.charges),tax:r2(sums.tax),feesTotal:r2(sums.fees),
  fees:[...fees].map(([l,amount])=>({label:l,amount:r2(amount)})).filter(f=>f.amount!==0),
  // Without breakdowns only the total is known; with them they must reconcile to the cent.
  balanced:!parts.length||Math.abs(sums.charges+sums.tax+sums.fees-total)<0.01,
  hasBreakdown:parts.length>0,
  releaseOf:related(tx,'DEFERRED_TRANSACTION_ID'),
  releasedBy:related(tx,'RELEASE_TRANSACTION_ID'),
  settlementId:related(tx,'SETTLEMENT_ID')[0]||null,
  skus,
 };
}
// Amazon posts a deferred payment (DEFERRED, later DEFERRED_RELEASED) and, when it pays out, a RELEASED
// copy of the same money. The pair point at each other; only one of them is counted.
function current(records){
 const ids=new Set(records.map(r=>r.transactionId));
 const replaced=new Set(records.flatMap(r=>r.releaseOf||[]));
 return records.filter(r=>!replaced.has(r.transactionId)&&!(r.releasedBy||[]).some(id=>ids.has(id)&&id!==r.transactionId));
}
// Money that is not part of a single order: advertising, storage, subscription, removals, reimbursements, payouts.
const SERVICE={FBAStorageBilling:'التخزين الشهري',FBALongTermStorageBilling:'التخزين طويل المدى',Subscription:'اشتراك البائع',FBARemoval:'رسوم السحب والإعدام',MfnPostageFee:'شحن الطلبات (Easy Ship)'};
function expenseCategory(r){
 const type=compact(r.type),desc=compact(r.description);
 if(/^(shipment|refund)$/i.test(type))return null;
 if(/transfer/i.test(type))return {key:'payout',label:'تحويلات للبنك',kind:'payout'};
 if(/productads|advertis/i.test(type+desc))return {key:'ads',label:'الإعلانات',kind:'expense'};
 if(/inventoryreimbursement/i.test(type))return {key:'reimbursement',label:'تعويضات المخزون',kind:'income'};
 if(/servicefee/i.test(type)){const label=SERVICE[desc]||(/storage/i.test(desc)?'التخزين الشهري':'رسوم خدمات أخرى');return {key:'service:'+label,label,kind:'expense'};}
 if(/adjustment/i.test(type))return {key:'adjustment',label:'تسويات ومكافآت',kind:'adjustment'};
 return {key:'other:'+type,label:text(r.type)||'حركة أخرى',kind:'adjustment'};
}
function accountExpenses(records){
 const rows=current(records).map(r=>({r,c:expenseCategory(r)})).filter(x=>x.c);
 const groups=new Map(),months=new Map();
 for(const{r,c}of rows){
  const g=groups.get(c.key)||{key:c.key,label:c.label,kind:c.kind,count:0,total:0,deferred:0};g.count++;g.total=r2(g.total+r.total);if(r.status==='DEFERRED')g.deferred=r2(g.deferred+r.total);groups.set(c.key,g);
  const m=r.postedAt.slice(0,7),x=months.get(m)||{month:m};x[c.key]=r2((x[c.key]||0)+r.total);months.set(m,x);
 }
 const order={expense:0,income:1,adjustment:2,payout:3};
 const categories=[...groups.values()].sort((a,b)=>order[a.kind]-order[b.kind]||a.total-b.total);
 return {categories,months:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)),
  totals:{expenses:r2(sum(categories.filter(c=>c.kind==='expense'),c=>c.total)),income:r2(sum(categories.filter(c=>c.kind==='income'),c=>c.total)),adjustments:r2(sum(categories.filter(c=>c.kind==='adjustment'),c=>c.total)),payouts:r2(sum(categories.filter(c=>c.kind==='payout'),c=>c.total))},
  lines:rows.map(({r,c})=>({date:r.postedAt,category:c.label,kind:c.kind,description:r.description,status:r.status,total:r.total,currency:r.currency,transactionId:r.transactionId,skus:r.skus})).sort((a,b)=>b.date.localeCompare(a.date))};
}
const sum=(rows,f)=>rows.reduce((t,r)=>t+f(r),0);
// ---- Finances API -> the row shape of the Date Range transaction report (the shape logic.js reads).
// Item breakdowns have no Sales/Expenses parent: ProductCharges, Shipping, PromoRebates, AmazonFees > Commission ...
function column(path){
 const names=path.map(compact).join('>');
 if(/promo/i.test(names))return 'promotional rebates';
 if(/amazonfees|fees|chargeback|commission|referral|closing|^tax$/i.test(names)){
  // ShippingHB (Easy Ship holdback) goes under fba fees, as the settlement import files it (owner decision 2026-12-16:
  // the settlement is final, so both sources must classify a fee the same way).
  if(/commission|referral/i.test(names))return 'selling fees';
  if(/fba|fulfil|chargeback|shippinghb|cod/i.test(names))return 'fba fees';
  return 'other transaction fees';
 }
 // Shipping first: "ShippingPrincipal" is shipping charged to the buyer, not the product price.
 if(/shipping/i.test(names))return 'shipping credits';
 // The cash-on-delivery fee the buyer pays ("Other > PaymentMethodFeePrincipal") is not the product's price either,
 // although its name ends in "Principal": a refund of 2,762 is 2,750 product + 12 COD fee.
 if(/paymentmethod|codfee|codcharge/i.test(names))return 'other';
 if(/productcharges|principal|principle/i.test(names))return 'product sales';
 return 'other';
}
const ORDER_COLUMNS=['product sales','shipping credits','promotional rebates','selling fees','fba fees','other transaction fees','other'];
// The parts of "fba fees" (each with its VAT): Pick & Pack (FBAPerUnitFulfillmentFee), shipping chargebacks
// (ShippingChargeback, ShippingHB) and the cash-on-delivery fee (CODChargeback). Extra columns; "fba fees" keeps the total.
const FBA_DETAIL=['fba pick pack','fba shipping','fba cod'];
function fbaDetail(text){
 if(/fulfil|pickpack|perunit|weighthandling|weightbased|fbafee/i.test(text))return 'fba pick pack';
 if(/cod/i.test(text))return 'fba cod';
 if(/shipping|hb/i.test(text))return 'fba shipping';
 return null;
}
function itemRow(base,item){
 const parts=leaves(item.breakdowns),sums={};
 for(const p of parts){const k=column(p.path);sums[k]=(sums[k]||0)+p.amount;if(k==='fba fees'){const d=fbaDetail(p.path.map(compact).join('>'));if(d)sums[d]=(sums[d]||0)+p.amount;}}
 const total=number(item.totalAmount?.currencyAmount)??sum(parts,p=>p.amount);
 // Only the real columns add up to the total; the fba detail keys are parts of "fba fees", not extra money.
 const rest=total-sum(ORDER_COLUMNS,k=>sums[k]||0);if(Math.abs(rest)>=0.005)sums.other=(sums.other||0)+rest;
 const ctx=(Array.isArray(item.contexts)?item.contexts:[]).find(c=>text(c?.sku)||text(c?.asin))||{};
 const row={...base,sku:text(ctx.sku),asin:text(ctx.asin),quantity:ctx.quantityShipped==null?'':String(ctx.quantityShipped),total:String(r2(total))};
 for(const k of ORDER_COLUMNS)row[k]=String(r2(sums[k]||0));
 for(const k of FBA_DETAIL)if(sums[k])row[k]=String(r2(sums[k]));
 return row;
}
// Service charges named and placed as Amazon's payments report has them: [type, description, column].
const SERVICE_ROW={FBAStorageBilling:['FBA Transaction fees','FBA Inventory Storage Fee','fba fees'],FBALongTermStorageBilling:['FBA Transaction fees','FBA Long-Term Storage Fee','fba fees'],Subscription:['Service Fee','Subscription','other transaction fees'],FBARemoval:['Service Fee','Removal Fee','other transaction fees'],MfnPostageFee:['Amazon Fees','Amazon Easy Ship Charges','selling fees']};
// The VAT inside a charge (its "Tax" breakdowns): Amazon's report lists a service fee's VAT under "other".
function chargeTax(tx){return r2(sum((Array.isArray(tx.items)?tx.items:[]).flatMap(i=>leaves(i.breakdowns)),p=>/(^|>)tax$/i.test(p.path.map(compact).join('>'))?p.amount:0));}
function toTransactionRows(tx){
 const rec=normalizeTransaction(tx);if(!rec)return [];
 const base={'date/time':rec.postedAt,'settlement id':rec.settlementId||'','order id':rec.orderId||'',description:'',source:'finances','transaction status':rec.status==='DEFERRED'?'Deferred':'Released',_financeId:rec.transactionId};
 const type=compact(rec.type);
 if(/^(shipment|refund)$/i.test(type)){
  const items=(Array.isArray(tx.items)?tx.items:[]).filter(i=>Array.isArray(i?.breakdowns)&&i.breakdowns.length);
  const kind=/refund/i.test(type)?'Refund':'Order';
  if(items.length)return items.map(i=>itemRow({...base,type:kind},i));
  return [itemRow({...base,type:kind},{breakdowns:tx.breakdowns,totalAmount:tx.totalAmount,contexts:rec.skus.map(s=>({sku:s.sku,asin:s.asin,quantityShipped:s.qty}))})];
 }
 const row=(t,description,col)=>({...base,type:t,description,sku:rec.skus[0]?.sku||'',[col]:String(rec.total),total:String(rec.total)});
 // A payout leaves the seller's Amazon balance: Amazon's payments report shows it negative.
 if(/transfer/i.test(type)){const r=row('Transfer',rec.description,'other'),out=String(-Math.abs(rec.total));r.other=out;r.total=out;return [r];}
 // A service fee: the charge under "other transaction fees", its VAT under "other" (as Amazon's report shows them).
 const service=(t,d)=>{const r=row(t,d,'other transaction fees'),tax=chargeTax(tx);if(tax){r['other transaction fees']=String(r2(rec.total-tax));r.other=String(tax);}return r;};
 if(/productads|advertis/i.test(type))return [service('Service Fee','Cost of Advertising')];
 if(/inventoryreimbursement/i.test(type)){
  // One line per reimbursed item, as Amazon's report lists them, each with its own SKU and amount.
  const items=(Array.isArray(tx.items)?tx.items:[]).filter(i=>number(i?.totalAmount?.currencyAmount)!==null);
  if(items.length>1)return items.map(i=>{const ctx=(Array.isArray(i.contexts)?i.contexts:[]).find(c=>text(c?.sku))||{},v=String(number(i.totalAmount.currencyAmount));return {...base,type:'Adjustment',description:'FBA Inventory Reimbursement - '+rec.description,sku:text(ctx.sku)||rec.skus[0]?.sku||'',other:v,total:v};});
  return [row('Adjustment','FBA Inventory Reimbursement - '+rec.description,'other')];
 }
 if(/servicefee/i.test(type)){const[t,d,col]=SERVICE_ROW[compact(rec.description)]||['Service Fee',rec.description,'other transaction fees'];return [col==='other transaction fees'?service(t,d):row(t,d,col)];}
 return [row(rec.type||'Adjustment',rec.description,'other')];
}
// Rows for every current Finances API transaction whose settlement is not imported yet. A DEFERRED transaction
// carries the id of the settlement it was deferred in, but that settlement report does not contain the money, so
// it is always kept; logic.js drops any order line a settlement already has for the same order + SKU.
function unsettledRows(payloads,importedSettlementIds){return unsettledEntries(payloads.map(financeEntry),importedSettlementIds);}
// What a stored payload contributes, computed once per payload version: callers keep these small entries instead
// of the raw payloads (tens of thousands of them once the history is read).
function financeEntry(payload){const rec=normalizeTransaction(payload);return {rec,rows:rec?toTransactionRows(payload):[]};}
function unsettledEntries(entries,importedSettlementIds){return unsettledKept(entries,importedSettlementIds).flatMap(e=>e.rows);}
function unsettledKept(entries,importedSettlementIds){
 const valid=entries.filter(e=>e.rec);
 const keep=new Set(current(valid.map(e=>e.rec)).map(r=>r.transactionId));
 return valid.filter(e=>keep.has(e.rec.transactionId)&&(e.rec.status==='DEFERRED'||!(e.rec.settlementId&&importedSettlementIds.has(e.rec.settlementId))));
}
const isRefund=r=>/refund/i.test(r.type)||/refund/i.test(r.description);
const isSale=r=>!isRefund(r)&&(/shipment|order/i.test(r.type)||/order payment/i.test(r.description));
module.exports={normalizeTransaction,current,isRefund,isSale,label,expenseCategory,accountExpenses,toTransactionRows,unsettledRows,financeEntry,unsettledEntries,unsettledKept,fbaDetail,FBA_DETAIL};
