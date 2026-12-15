// One product inside one seller account, from the first inbound shipment to sale, return, reimbursement and removal.
// Pure: reads the derived store (logic.build). Rows match by account + SKU only; identical SKUs never join across accounts.
const {isSale}=require('./order-sales');
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const sum=(rows,f)=>rows.reduce((t,r)=>t+(Number(f(r))||0),0);
const T=v=>String(v??'').trim();
const REIMBURSEMENT_AR={Lost_Warehouse:'ضاع في مخزن أمازون',Damaged_Warehouse:'اتلف في مخزن أمازون',Lost_Inbound:'ضاع في الشحنة الواردة',Damaged_Inbound:'اتلف في الشحنة الواردة',CustomerReturn:'مرتجع عميل لم يرجع أو رجع تالف',CustomerServiceIssue:'مشكلة خدمة عملاء',Reimbursement_Reversal:'عكس تعويض',Removal_Order_Lost:'ضاع في أمر سحب',Removal_Order_Damaged:'اتلف في أمر سحب',FeeCorrection:'تصحيح رسوم',GeneralAdjustment:'تسوية عامة'};
const reimbursementLabel=reason=>REIMBURSEMENT_AR[T(reason).replace(/\s+/g,'_')]||T(reason)||'سبب غير مسجّل';
function productLifecycle(d,{account,sku}){
 const mine=r=>r&&r.account===account&&T(r.sku)===sku;
 const product=(d.inventory||[]).find(i=>mine(i)&&!i.duplicate)||(d.inventory||[]).find(mine)||null;
 // ---- Inbound shipments: received, still in transit, missing after Amazon closed the shipment
 const shipments=(d.shipments||[]).filter(mine);
 const shipmentState=s=>s.check==='MISSING'?'missing':s.transit>0?'transit':s.received>=s.shipped?'received':'receiving';
 const inbound={
  count:new Set(shipments.map(s=>s.po)).size,
  shipped:sum(shipments,s=>s.shipped),received:sum(shipments,s=>s.received),inTransit:sum(shipments,s=>s.transit),missing:sum(shipments,s=>s.missing),
  missingValue:r2(sum(shipments,s=>s.lossValue)),
  byState:{received:shipments.filter(s=>shipmentState(s)==='received').length,transit:shipments.filter(s=>['transit','receiving'].includes(shipmentState(s))).length,missing:shipments.filter(s=>shipmentState(s)==='missing').length},
 };
 // ---- Sales
 const orders=(d.orders||[]).filter(mine),sales=orders.filter(isSale);
 const sold={orders:new Set(sales.map(o=>o.orderId)).size,units:sum(sales,o=>o.qty),value:r2(sum(sales,o=>o.itemPrice)),cost:r2(sum(sales,o=>o.totalCost)),costKnown:sales.every(o=>o.productFound),
  cancelledUnits:sum(orders.filter(o=>o.cancelled),o=>o.qty),otherUnits:sum(orders.filter(o=>!isSale(o)&&!o.cancelled),o=>o.qty)};
 // ---- Returns and refunds
 const returns=(d.returns||[]).filter(mine);
 const refundsNoReturn=(d.refunds||[]).filter(r=>mine(r)&&r.status==='No return received');
 const returned={units:sum(returns,r=>r.qty),backToStock:sum(returns.filter(r=>r.sellable),r=>r.qty),unsellable:sum(returns.filter(r=>!r.sellable),r=>r.qty),
  unsellableReimbursed:sum(returns.filter(r=>!r.sellable),r=>Math.min(r.qty,r.reimbursedQty||0)),loss:r2(sum(returns,r=>r.loss)),
  refundedWithoutReturn:{units:sum(refundsNoReturn,r=>r.qty),amount:r2(sum(refundsNoReturn,r=>r.amount))}};
 // ---- Reimbursements: per order (customer side) and per inventory (warehouse / inbound)
 const reimbursements=(d.reimbursements||[]).filter(mine);
 const split=rows=>{const groups=new Map();for(const r of rows){const k=reimbursementLabel(r.reason);const g=groups.get(k)||{reason:k,count:0,cashQty:0,inventoryQty:0,amount:0};g.count++;g.cashQty+=r.cashQty||0;g.inventoryQty+=r.inventoryQty||0;g.amount=r2(g.amount+(r.amount||0));groups.set(k,g);}return [...groups.values()].sort((a,b)=>b.amount-a.amount);};
 const orderReimb=reimbursements.filter(r=>T(r.orderId)),stockReimb=reimbursements.filter(r=>!T(r.orderId));
 const reimbursed={order:{amount:r2(sum(orderReimb,r=>r.amount)),units:sum(orderReimb,r=>r.qty),reasons:split(orderReimb)},inventory:{amount:r2(sum(stockReimb,r=>r.amount)),units:sum(stockReimb,r=>r.qty),reasons:split(stockReimb)}};
 // ---- Removals, and how they relate to unsellable returns
 const removals=(d.removals||[]).filter(mine);
 const unsellableRemoval=r=>/unsellable|defective|customer.?damaged|carrier.?damaged|warehouse.?damaged/i.test(r.disposition);
 const removed={orders:new Set(removals.map(r=>r.orderId)).size,requested:sum(removals,r=>r.requested),shippedBack:sum(removals,r=>r.shipped),disposed:sum(removals,r=>r.disposed),inProcess:sum(removals,r=>r.inProcess),cancelled:sum(removals,r=>r.cancelled),fees:r2(sum(removals,r=>r.fee)),
  unsellable:{shippedBack:sum(removals.filter(unsellableRemoval),r=>r.shipped),disposed:sum(removals.filter(unsellableRemoval),r=>r.disposed)}};
 // ---- Warehouse movements Amazon recorded
 const ledger=(d.ledger||[]).filter(mine);
 const events={};for(const l of ledger){const k=l.eventAr||l.event||'حركة';events[k]=(events[k]||0)+l.qty;}
 const adjustments={};for(const l of ledger.filter(l=>l.event==='Adjustments')){const k=l.reasonAr||l.reason||'تسوية';adjustments[k]=(adjustments[k]||0)+l.qty;}
 // ---- Stock now, as Amazon counts it
 const stock=product?{available:product.amzAvailable||0,reserved:product.amzReserved||0,unsellable:product.amzUnfulfillable||0,researching:product.amzResearching||0,inbound:product.amzInbound||0,total:product.stock||0,value:Number.isFinite(product.stockValue)?r2(product.stockValue):null}:null;
 // Unsellable units that came back and were neither removed nor reimbursed; Amazon's own unsellable count is the reference.
 const unsellableOpen=Math.max(0,returned.unsellable-returned.unsellableReimbursed-removed.unsellable.shippedBack-removed.unsellable.disposed);
 const timeline=[
  ...shipments.map(s=>({date:s.date,kind:'shipment',title:`شحنة ${s.po}: أُرسل ${s.shipped}، استُلم ${s.received}`+(s.missing?`، ناقص ${s.missing}`:s.transit?`، في الطريق ${s.transit}`:''),state:shipmentState(s)})),
  ...returns.map(r=>({date:r.date,kind:'return',title:`مرتجع ${r.qty} من الطلب ${r.orderId} · ${r.sellable?'رجع المخزن صالح':'غير صالح: '+r.disposition}`,state:r.sellable?'received':'missing'})),
  ...reimbursements.map(r=>({date:r.date,kind:'reimbursement',title:`تعويض ${reimbursementLabel(r.reason)} · ${r.qty} وحدة · ${r.amount}`+(r.orderId?` · الطلب ${r.orderId}`:''),state:'received'})),
  ...removals.map(r=>({date:r.date,kind:'removal',title:`أمر سحب ${r.orderId} (${r.type||'Removal'}): مطلوب ${r.requested}، اتشحن ${r.shipped}، اتعدم ${r.disposed}`+(r.inProcess?`، قيد التنفيذ ${r.inProcess}`:''),state:r.inProcess?'transit':'received'})),
  ...ledger.filter(l=>l.event==='Adjustments').map(l=>({date:l.date,kind:'adjustment',title:`${l.reasonAr||l.reason||'تسوية'}: ${l.qty}`,state:l.qty<0?'missing':'received'})),
 ].filter(e=>e.date).sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 const months=new Map();for(const o of sales){const m=String(o.date||'').slice(0,7);if(!m)continue;const x=months.get(m)||{month:m,units:0,value:0};x.units+=o.qty;x.value=r2(x.value+o.itemPrice);months.set(m,x);}
 return {
  product:product?{sku,asin:product.asin,fnsku:product.fnsku,name:product.name,account,unitCost:product.cost??null,costKnown:product.costKnown!==false}:{sku,account,asin:shipments[0]?.asin||orders[0]?.asin||'',name:orders[0]?.name||'',unitCost:null,costKnown:false},
  found:!!(product||shipments.length||orders.length||returns.length),
  inbound,sold,returned,reimbursed,removed,stock,unsellableOpen,events,adjustments,
  salesByMonth:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)),
  shipments:shipments.map(s=>({po:s.po,date:s.date,status:s.status,shipped:s.shipped,received:s.received,inTransit:s.transit,missing:s.missing,state:shipmentState(s)})),
  timeline:timeline.slice(0,300),
 };
}
module.exports={productLifecycle,reimbursementLabel};
