// Money and units of one order, from the rows already linked to it. Pure and EGP-only:
// settlement lines are the source of truth for fees; anything not yet settled stays unknown (null),
// never guessed from the item price.
const {current:financeCurrent,isSale:financeIsSale,isRefund:financeIsRefund}=require('./finances-api');
const T=v=>String(v??'').trim();
const known=v=>T(v)!==''&&Number.isFinite(Number(T(v).replace(/,/g,'')));
const N=v=>known(v)?Number(T(v).replace(/,/g,'')):0;
const r2=x=>x===null?null:Math.round((x+Number.EPSILON)*100)/100;
const sum=(rows,f)=>rows.reduce((t,r)=>t+f(r),0);
const CHARGE=['product sales','shipping credits','promotional rebates'];
const FEES=[['selling fees','عمولة البيع'],['fba fees','رسوم FBA والشحن'],['other transaction fees','رسوم معاملات أخرى'],['other','مبالغ أخرى']];
const charges=t=>sum(CHARGE,k=>N(t[k]));
// A settlement line replaces the hand-uploaded Date Range line for the same type + SKU.
function dedupe(transactions){
 const settled=new Set(transactions.filter(t=>T(t.source)==='settlement').map(t=>T(t.type).toLowerCase()+'|'+T(t.sku)));
 return transactions.filter(t=>T(t.source)==='settlement'||!settled.has(T(t.type).toLowerCase()+'|'+T(t.sku)));
}
function feeLines(rows){return FEES.map(([key,label])=>({key,label,amount:r2(sum(rows,t=>N(t[key])))})).filter(f=>f.amount!==0);}
// Finances API records (finances-api.js) grouped the same way as settlement lines.
function financeSide(records){
 if(!records.length)return null;
 const fees=new Map();for(const r of records)for(const f of r.fees)fees.set(f.label,(fees.get(f.label)||0)+f.amount);
 return {value:r2(sum(records,r=>r.charges)),tax:r2(sum(records,r=>r.tax)),fees:[...fees].map(([label,amount])=>({label,amount:r2(amount)})).filter(f=>f.amount!==0),feesTotal:r2(sum(records,r=>r.feesTotal)),net:r2(sum(records,r=>r.total)),
  balanced:records.every(r=>r.balanced),detailed:records.every(r=>r.hasBreakdown),statuses:[...new Set(records.map(r=>r.status))],currency:[...new Set(records.map(r=>r.currency))]};
}
// Finances API records whose settlement is not among the imported settlement lines are added on top of them.
function addUnsettled(target,settledRows,records){
 const ids=new Set(settledRows.map(t=>T(t['settlement id'])).filter(Boolean));
 const extra=financeSide(records.filter(r=>!r.settlementId||!ids.has(r.settlementId)));
 if(!extra)return null;
 const fees=new Map(target.fees.map(f=>[f.label,f.amount]));for(const f of extra.fees)fees.set(f.label,(fees.get(f.label)||0)+f.amount);
 target.fees=[...fees].map(([label,amount])=>({label,amount:r2(amount)})).filter(f=>f.amount!==0);
 target.feesTotal=r2(target.feesTotal+extra.feesTotal);target.net=r2(target.net+extra.net);
 return extra;
}
// paymentOpen: Amazon's financial cycle for this order is still open (recent order, Finances API has not read
// past it yet), so a missing payment is "on its way", not missing data.
function orderEconomics({items=[],transactions=[],returns=[],reimbursements=[],refunds=[],finances=[],replacements=[],paymentOpen=false,refundOpen=false,expectedFees=null}){
 const tx=dedupe(transactions),type=t=>T(t.type).toLowerCase();
 const orderTx=tx.filter(t=>type(t)==='order'),refundTx=tx.filter(t=>type(t)==='refund'),otherTx=tx.filter(t=>!['order','refund'].includes(type(t)));
 const live=financeCurrent(finances),liveSale=financeSide(live.filter(financeIsSale)),liveRefund=financeSide(live.filter(financeIsRefund));
 const active=items.filter(i=>i.active);
 const units=sum(active,i=>Number(i.qty)||0);
 const notes=[];
 // ---- Sale: settlement first; Finances API fills the gap until the settlement arrives.
 const settled=orderTx.length>0,provisional=!settled&&!!liveSale;
 const expectedValue=active.length&&active.every(i=>typeof i.itemPrice==='number')?r2(sum(active,i=>i.itemPrice)):null;
 const sale={
  settled,provisional,
  source:settled?'تسوية Amazon':provisional?'Finances API قبل التسوية':null,
  expectedValue,
  value:settled?r2(sum(orderTx,charges)):provisional?liveSale.value:null,
  fees:settled?feeLines(orderTx):provisional?liveSale.fees:[],
  feesTotal:settled?r2(sum(orderTx,t=>sum(FEES,([k])=>N(t[k])))):provisional?liveSale.feesTotal:null,
  net:settled?r2(sum(orderTx,t=>N(t.total))):provisional?liveSale.net:null,
  statuses:provisional?liveSale.statuses:[],
  settlementIds:[...new Set(orderTx.map(t=>T(t['settlement id'])).filter(Boolean))],
 };
 // Not posted yet: the order still brings in its sale minus the fees Amazon takes on this SKU (expected fees).
 if(!settled&&!provisional&&active.length&&expectedFees!==null&&expectedValue!==null){
  sale.expected=true;sale.fees=[{label:'رسوم أمازون المتوقعة',amount:r2(-expectedFees)}];sale.feesTotal=r2(-expectedFees);sale.net=r2(expectedValue-expectedFees);sale.value=expectedValue;
  sale.source='متوقع: مبلغ البيع − رسوم أمازون المتوقعة';
 }
 // A later shipment of a settled order sits in a settlement that is not imported yet: add it from Finances API.
 const laterSale=settled?addUnsettled(sale,orderTx,live.filter(financeIsSale)):null;
 if(laterSale){sale.value=r2(sale.value+laterSale.value);sale.partial=true;sale.source='تسوية Amazon + Finances API';notes.push('جزء من البيع (شحنة لاحقة) من Finances API لأنه في تسوية لم تُستورد بعد');}
 if(provisional){notes.push('أرقام البيع من Finances API'+(liveSale.statuses.includes('DEFERRED')?'؛ المبلغ مؤجّل ولم يُصرف بعد':'')+'، وستُستبدل بالتسوية عند وصولها');if(!liveSale.balanced)notes.push('تفاصيل رسوم Finances API لا تطابق الإجمالي؛ الصافي صحيح والتفاصيل تحتاج مراجعة');if(!liveSale.detailed)notes.push('Finances API أرسلت الإجمالي فقط بدون تفصيل الرسوم');}
 // ---- Cost of the units that left as a sale
 const costKnown=active.every(i=>typeof i.totalCost==='number');
 const productCost=costKnown?r2(sum(active,i=>i.totalCost)):null;
 const unitCost=units&&costKnown?productCost/units:null;
 const unitPrice=units&&expectedValue?expectedValue/units:null;
 // ---- Returns: what came back and in which condition
 const returned=returns.reduce((a,r)=>{const q=Number(r.qty)||0;if(r.sellable){a.sellable+=q;a.restockedCost+=q*(Number(r.unitCost)||0);}else{a.unsellable+=q;a.unsellableReimbursed+=Math.min(q,Number(r.reimbursedQty)||0);}a.qty+=q;return a;},{qty:0,sellable:0,unsellable:0,unsellableReimbursed:0,restockedCost:0});
 const notReturned=refunds.filter(r=>r.status==='No return received');
 const refundSettled=refundTx.length>0,refundLive=!refundSettled&&!!liveRefund;
 // logic.js marks a return "No refund issued" once Finances API has read 30 days past it without a refund.
 const noRefund=!refundSettled&&!refundLive&&refunds.some(r=>r.source==='No refund issued');
 // A returned order that Amazon replaced with a free replacement order was not refunded: no estimated refund.
 const replacedNotRefunded=replacements.length>0&&!refundSettled&&!refundLive;
 const estimatedRefund=returns.length&&!refundSettled&&!refundLive&&!noRefund&&!replacedNotRefunded?r2(-sum(returns,r=>Number(r.salesDeduction)||0)):null;
 const refund={
  happened:refundSettled||refundLive||returns.length>0||notReturned.length>0,
  settled:refundSettled,provisional:refundLive,
  source:refundSettled?'تسوية Amazon':refundLive?'Finances API قبل التسوية':replacedNotRefunded&&returns.length?'استبدال: اتبعت بديل للعميل ومفيش استرداد':noRefund?'لم يتم استرداد مبلغ للعميل':estimatedRefund!==null?'تقدير من تقرير المرتجعات':null,
  noRefund,
  replaced:replacedNotRefunded&&returns.length>0,
  refunded:refundSettled?r2(sum(refundTx,charges)):refundLive?liveRefund.value:noRefund||replacedNotRefunded?0:estimatedRefund,
  estimated:estimatedRefund!==null,
  // Commission Amazon gives back is positive; the refund administration fee is negative.
  fees:refundSettled?feeLines(refundTx):refundLive?liveRefund.fees:[],
  feesTotal:refundSettled?r2(sum(refundTx,t=>sum(FEES,([k])=>N(t[k])))):refundLive?liveRefund.feesTotal:null,
  net:refundSettled?r2(sum(refundTx,t=>N(t.total))):refundLive?liveRefund.net:noRefund||replacedNotRefunded?0:estimatedRefund,
 };
 if(noRefund)notes.push('المنتج رجع ولم تسجّل Amazon أي استرداد خلال 30 يومًا؛ تابع الحالة، وأي استرداد لاحق يُحتسب تلقائيًا');
 const laterRefund=refundSettled?addUnsettled(refund,refundTx,live.filter(financeIsRefund)):null;
 if(laterRefund){refund.refunded=r2(refund.refunded+laterRefund.value);refund.partial=true;refund.source='تسوية Amazon + Finances API';notes.push('جزء من الاسترداد من Finances API لأنه في تسوية لم تُستورد بعد');}
 if(refundLive){notes.push('أرقام الاسترداد من Finances API قبل التسوية');if(!liveRefund.balanced)notes.push('تفاصيل رسوم الاسترداد لا تطابق إجماليها؛ الصافي صحيح');}
 const units_={
  sold:units,
  returned:returned.qty,
  backToStock:returned.sellable,
  unsellable:returned.unsellable,
  // Settlement refund lines often leave the quantity empty; then the refunded amount tells how many units.
  notReturned:sum(notReturned,r=>Number(r.qty)>0?Number(r.qty):unitPrice&&Number(r.amount)>0?Math.min(units,Math.max(1,Math.round(Number(r.amount)/unitPrice))):0),
 };
 // ---- Reimbursements tied to this order. The settlement also posts the same money as an
 // "FBA Inventory Reimbursement" adjustment line: count it once, from the reimbursement report when present.
 const isReimbursementLine=t=>/reimbursement/i.test(T(t.description))||/reimbursement/i.test(T(t.type));
 const reimbursementLines=otherTx.filter(isReimbursementLine),otherLines=otherTx.filter(t=>!isReimbursementLine(t));
 const fromReport=reimbursements.length>0;
 const reimbursed={
  cash:r2(fromReport?sum(reimbursements,r=>Number(r.amount)||0):sum(reimbursementLines,t=>N(t.total))),
  source:fromReport?'تقرير التعويضات':reimbursementLines.length?'سطر التعويض في التسوية':null,
  cashQty:sum(reimbursements,r=>Number(r.cashQty)||0),
  inventoryQty:sum(reimbursements,r=>Number(r.inventoryQty)||0),
  reasons:[...new Set(reimbursements.map(r=>T(r.reason)).filter(Boolean))],
 };
 if(reimbursed.cash&&!returned.sellable&&refund.happened)notes.push('التعويض يحل محل المبلغ المسترد للعميل؛ نتيجة الطلب = التعويض − التكلفة');
 // Units Amazon put back into stock (sellable return or inventory reimbursement) recover their cost.
 const recoveredCost=unitCost===null?null:r2(returned.restockedCost+reimbursed.inventoryQty*unitCost);
 // A free replacement unit sent for this order is a further cost of this order.
 const replacementCost=replacements.every(r=>typeof r.totalCost==='number')?r2(sum(replacements,r=>r.totalCost)):null;
 if(replacements.length)notes.push('أمازون أرسلت وحدة بديلة مجانًا ('+replacements.map(r=>r.orderId).join('، ')+')؛ تكلفتها مخصومة من نتيجة هذا الطلب');
 const other={net:r2(sum(otherLines,t=>N(t.total))),lines:otherLines.map(t=>({type:T(t.type),description:T(t.description),amount:r2(N(t.total))}))};
 const missing=[],pending=[];
 if(!settled&&!provisional&&active.length){
  if(sale.expected)notes.push('أمازون لسه ما سجلتش رسوم الطلب؛ الصافي محسوب برسوم متوقعة من نفس المنتج، وبيتبدل بالرسوم الفعلية أول ما تتسجل');
  if(paymentOpen){pending.push('مدفوعات أمازون للطلب لسه ما وصلتش: الدورة المالية لسه مفتوحة، وهتظهر تلقائيًا أول ما أمازون تسجلها');if(!sale.expected)sale.source='بانتظار مدفوعات أمازون';}
  else if(sale.expected)missing.push('رسوم أمازون لهذا الطلب متوقعة وليست مسجلة رغم مرور الدورة المالية؛ راجع التسوية');
  else missing.push('مصاريف أمازون غير معروفة حتى تصل تسوية الطلب أو معاملة Finances API');
 }
 if(provisional&&liveSale.currency.some(c=>c!=='EGP'))missing.push('عملة معاملة Finances API ليست جنيهًا مصريًا');
 if(!costKnown)missing.push('تكلفة بعض البنود غير معروفة');
 if(replacementCost===null)missing.push('تكلفة الوحدة البديلة غير معروفة');
 if(refund.estimated&&refundOpen)pending.push('مبلغ الاسترداد لسه ما وصلش من أمازون (المرتجع في الدورة المالية المفتوحة)؛ المعروض تقدير من تقرير المرتجعات لحد ما يوصل');
 else if(refund.estimated)missing.push('مبلغ الاسترداد تقديري من تقرير المرتجعات حتى تصل التسوية');
 const complete=!missing.length&&!pending.length;
 const amazonNet=sale.net!==null?r2(sale.net+(refund.net||0)+other.net):null;
 const netCost=productCost===null||recoveredCost===null||replacementCost===null?null:r2(productCost-recoveredCost+replacementCost);
 // Refunded and reimbursed order: the owner's rule (2026-11-15) is result = reimbursement − cost. Amazon has
 // already taken its fees from the sale; the fees it did not return are shown for information, not deducted.
 const reimbursedCase=reimbursed.cash>0&&refund.happened&&sale.net!==null&&refund.net!==null&&netCost!==null?{
  reimbursementMinusCost:r2(reimbursed.cash-netCost),
  feesNotReturned:r2((sale.feesTotal||0)+(refund.feesTotal||0)),
  valueNotRefunded:r2((sale.value||0)+(refund.refunded||0)),
  other:other.net,
  cashResult:amazonNet===null?null:r2(amazonNet+reimbursed.cash-netCost),
 }:null;
 const finalNet=reimbursedCase?reimbursedCase.reimbursementMinusCost:amazonNet!==null&&netCost!==null?r2(amazonNet+reimbursed.cash-netCost):null;
 return {currency:'EGP',complete,missing,pending,paymentPending:pending.length>0,notes,sale,refund,units:units_,reimbursed,other,replacements,cost:{product:productCost,recovered:recoveredCost,replacement:replacementCost,net:netCost},amazonNet,finalNet,reimbursedCase};
}
module.exports={orderEconomics,dedupe};
