// Called inside one seller partition. Product identity alone never proves an event link.
const key=r=>r.orderId&&r.asin?r.orderId+'|'+r.asin:null;
function linkReturns(returns,reimbursements){
 const groups=new Map();
 for(const r of returns){const k=key(r);if(k){if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}}
 const byId=new Map();
 for(const r of reimbursements){if(!r.reimbursementId)continue;if(!byId.has(r.reimbursementId))byId.set(r.reimbursementId,[]);byId.get(r.reimbursementId).push(r);}
 // An adjustment can inherit an order only from a unique original product match.
 for(const r of reimbursements){
  if(r.originalReimbursementId){
   const parents=(byId.get(r.originalReimbursementId)||[]).filter(p=>p.asin&&p.asin===r.asin&&(!r.orderId||!p.orderId||r.orderId===p.orderId));
   const ids=[...new Set(parents.map(p=>p.orderId).filter(Boolean))];if(!r.orderId&&ids.length===1)r.orderId=ids[0];
   r.adjustmentReview=parents.length!==1||r.amount<0&&r.cashQty>0;
   if(parents.length===1&&!r.adjustmentReview){const parent=parents[0];r.impact=parent.impact;
    if(!r.costFrozen){r.cost=parent.cost;r.productFound=parent.productFound;r.costReason=parent.costReason;r.productCost=r.cashQty*r.cost;r.profit=r.amount-r.productCost;}
   }
  }
  r.returnLinkStatus='لا يوجد مرتجع مطابق';r.linkedReturnIds='';
 }
 const candidates=new Map();
 for(const r of reimbursements){const k=key(r);if(k&&groups.has(k)){if(!candidates.has(k))candidates.set(k,[]);candidates.get(k).push(r);}}
 for(const r of returns){
  r.reimbursement=0;r.claimReimbursed=0;r.reimbursedQty=0;r.inventoryReimbursedQty=0;r.reimbursementIds='';
  r.reimbursementLink='لا يوجد تعويض مرتبط';r.linkReview=false;
 }
 for(const[k,group]of groups){
  const evidence=candidates.get(k)||[];if(!evidence.length)continue;
  // Multiple physical return events cannot be allocated by ASIN or by row order.
  const safe=group.length===1&&!group[0].sellable&&evidence.every(e=>/customerreturn/i.test(e.reason)||e.originalReimbursementId&&
   (byId.get(e.originalReimbursementId)||[]).some(p=>p.asin===e.asin&&p.orderId===e.orderId&&/customerreturn/i.test(p.reason)));
  const amount=evidence.reduce((n,e)=>n+e.amount,0),qty=evidence.reduce((n,e)=>n+e.qty,0);
  const valid=safe&&evidence.every(e=>e.amountKnown!==false&&e.quantityKnown!==false)&&qty>=0&&qty<=group[0].qty&&amount>=0;
  for(const r of group){r.reimbursementIds=evidence.map(e=>e.reimbursementId).filter(Boolean).join('، ');r.reimbursementLink=valid?'الطلب + ASIN داخل الحساب':'مطابقة محتملة؛ تحتاج مراجعة';r.linkReview=!valid;}
  for(const e of evidence){e.returnLinkStatus=valid?'مرتبط بمرتجع محدد':'تحتاج مراجعة الإسناد';e.linkedReturnIds=valid?String(group[0].id??group[0].ukey??''):'';}
  if(valid){const r=group[0];r.reimbursement=amount;r.claimReimbursed=amount;r.reimbursedQty=qty;r.inventoryReimbursedQty=evidence.reduce((n,e)=>n+e.inventoryQty,0);}
 }
 for(const r of returns){
  const covered=r.reimbursedQty>0&&r.reimbursedQty>=r.qty;
  r.reimbStatus=r.sellable?'No Claim Needed':r.linkReview?'Needs Review':covered?'Reimbursed':r.reimbursedQty>0||r.reimbursement>0?'Partial Reimbursement':'No Reimbursement';
  r.claimStatus=r.linkReview?'Needs Review':covered?'Reimbursed':r.reimbursedQty>0||r.reimbursement>0?'Partial Reimbursement':'Need Claim';
  r.reimbSale=r.reimbursement;
  r.loss=r.sellable?0:Math.max(0,r.qty-r.reimbursedQty)*r.unitCost;
 }
}
function linkRemovals(removals,ledger){
 const groups=new Map();for(const r of removals){const k=r.orderId+'|'+r.asin;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
 const movements=new Map();for(const l of ledger){if(l.event!=='VendorReturns'||!l.reference||!l.asin)continue;const k=l.reference+'|'+l.asin;if(!movements.has(k))movements.set(k,[]);movements.get(k).push(l);}
 for(const r of removals){
  const candidates=r.orderId&&r.asin?movements.get(r.orderId+'|'+r.asin)||[]:[];
  const exact=candidates.filter(l=>r.fnsku&&l.fnsku===r.fnsku||r.sku&&l.sku===r.sku);
  const rows=exact.length?exact:(groups.get(r.orderId+'|'+r.asin).length===1?candidates:[]);
  const unique=rows.filter(l=>groups.get(r.orderId+'|'+r.asin).filter(other=>other.fnsku&&other.fnsku===l.fnsku||other.sku&&other.sku===l.sku).length<=1);
  r.ledgerQty=unique.reduce((n,l)=>n+Math.abs(l.qty),0);r.ledgerReferences=unique.map(l=>l.id).join('، ');
  r.ledgerStatus=!unique.length?'مرجع حركة السحب غير متاح أو غير مطابق':r.ledgerQty===r.shipped+r.disposed?'مطابق لحركة المخزون':'اختلاف كميات؛ يحتاج مراجعة';
  r.costReview=r.disposed>0?'إعدام يحتاج تسوية تكلفة دون تكرار خسارة المرتجع':r.shipped>0?'نقل مخزون؛ يلزم تأكيد الاستلام خارج Amazon':'قيد التنفيذ';
  r.feeTreatment='رسوم التقرير للمرجع؛ تُحتسب المصروفات من التسويات فقط';
 }
}
// Disposed units are a cost only once. A unit that came back unsellable from a customer already carries its cost in
// return losses; a unit disposed from stock (warehouse or distributor damage, expiry) was never sold, so its cost is a
// separate expense. Called inside one seller partition; returns are matched by SKU and must predate the disposal.
function classifyDisposals(removals,returns){
 const pool=new Map();
 for(const r of [...returns].filter(r=>!r.sellable&&r.loss>0).sort((a,b)=>String(a.date).localeCompare(String(b.date)))){
  const open=Math.max(0,r.qty-(r.reimbursedQty||0));if(!open)continue;
  if(!pool.has(r.sku))pool.set(r.sku,[]);pool.get(r.sku).push({date:r.date,open,id:r.id});
 }
 const losses=[];
 for(const r of [...removals].filter(r=>r.disposed>0).sort((a,b)=>String(a.date).localeCompare(String(b.date)))){
  let covered=0;const links=[];
  for(const unit of pool.get(r.sku)||[]){if(covered>=r.disposed)break;if(!unit.open||(r.date&&unit.date&&unit.date>r.date))continue;const take=Math.min(unit.open,r.disposed-covered);unit.open-=take;covered+=take;links.push(unit.id);}
  const qty=r.disposed-covered,known=r.costKnown!==false&&Number.isFinite(r.unitCost);
  r.disposalCoveredQty=covered;r.disposalLossQty=qty;r.disposalLoss=qty&&known?qty*r.unitCost:0;r.disposalCostKnown=!qty||known;
  r.costReview=!qty?'مغطى بخسارة مرتجع تالف محسوبة؛ لا تُضاف تكلفة':covered?`${covered} وحدة مغطاة بخسارة مرتجع، و${qty} خسارة إعدام بالتكلفة`:known?'خسارة إعدام بالتكلفة':'إعدام بتكلفة غير معروفة';
  if(qty)losses.push({id:r.id,source:'disposal',date:r.date,account:r.account,orderId:r.orderId,sku:r.sku,asin:r.asin,fnsku:r.fnsku,name:r.name,reason:'إعدام وحدات تالفة من المخزون',disposition:r.disposition,qty,unitCost:r.unitCost,costKnown:known,loss:known?qty*r.unitCost:null,coveredQty:covered,coveredBy:links.join('، ')});
 }
 return losses;
}
function financialIssues(d,from,to,account=null){
 const issues=[],belongs=r=>!account||r.account===account,inRange=r=>belongs(r)&&r.date&&r.date>=from&&r.date<=to;
 const add=(source,r,reason,fix)=>issues.push({source,id:r.id,account:r.account,sku:r.sku,asin:r.asin,orderId:r.orderId,reason,fix});
 const quantities=new Map();for(const r of d.returns||[]){if(!belongs(r)||!key(r)||r.date>to)continue;const k=r.account+'|'+key(r);quantities.set(k,(quantities.get(k)||0)+r.qty);}
 for(const r of d.returns||[])if(inRange(r)){
  if(r.orderLinked===false)add('returns',r,'الطلب الأصلي للمرتجع غير موجود','استكمل تاريخ الطلبات لتحديد البيع والتكلفة الأصلية.');
  if(r.orderLinked&&quantities.get(r.account+'|'+key(r))>r.originalOrderQty)add('returns',r,'كمية المرتجعات تتجاوز كمية الطلب','راجع تعدد أحداث المرتجع وتكرار التقارير قبل ترحيل التكلفة.');
  if(r.linkReview)add('returns',r,'إسناد تعويض المرتجع غير محسوم','راجع رقم الطلب وASIN وأرقام التعويض؛ لا يكفي تشابه المنتج لإغلاق المطالبة.');
  if(r.inventoryReimbursedQty>0)add('returns',r,'تعويض مخزني يحتاج مراجعة حركة الوحدات','طابق الوحدات المعوضة مع سجل المخزون قبل اعتماد أثر التكلفة.');
 }
 for(const r of d.refunds||[])if(inRange(r)){
  // A return in Amazon's still-open financial cycle: its refund is on its way, not missing.
  const through=(d.financeCoverage||{})[r.account]?.through;
  const open=through&&r.date>=new Date(Date.parse(through)-3*86400000).toISOString().slice(0,10);
  if(r.source==='Returns report'&&!open)add('refunds',r,'خصم مرتجع تقديري دون حركة رد مالي','استكمل التسويات لتأكيد المبلغ المردود وتاريخه.');
  else if(r.counted===false)add('refunds',r,'رد مالي لطلب خارج البيانات','استكمل الطلب الأصلي قبل اعتماد الفترة المالية.');
 }
 for(const r of d.reimbursements||[])if(inRange(r)&&r.adjustmentReview)add('reimbursements',r,'عكس تعويض يحتاج مراجعة','طابق التعويض الأصلي وASIN وإشارة الكمية والمبلغ قبل اعتماد تكلفة العكس.');
 // Disposals are settled by classifyDisposals; only an uncovered unit without a known cost still blocks the period.
 for(const r of d.disposals||[])if(inRange(r)&&!r.costKnown)add('removals',r,'إعدام بتكلفة غير معروفة','أكمل تكلفة المنتج لتسجيل خسارة الإعدام.');
 return issues;
}
module.exports={linkReturns,linkRemovals,classifyDisposals,financialIssues};
