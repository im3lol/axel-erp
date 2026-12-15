// What Amazon owes the seller, and what it has already paid, in three places: inbound shipments, the warehouse and
// customer returns. Called inside one seller partition; rows match by SKU only within that seller.
const N=v=>Number.isFinite(Number(v))?Number(v):0;
const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const sum=(rows,f)=>rows.reduce((t,r)=>t+N(f(r)),0);
const byDate=(a,b)=>String(a.date||'').localeCompare(String(b.date||''));
const status=(owed,paid)=>!owed?(paid?'تعويض بدون فقد مسجّل':'لا يوجد فقد'):paid>=owed?'تم التعويض':paid>0?'تعويض جزئي':'لم يتم التعويض';
// Amazon reimbursement reasons for units lost or damaged before reaching the customer.
const INBOUND=/^(lost_inbound|damaged_inbound|missing_from_inbound)$/i;
const WAREHOUSE=/^(lost_warehouse|damaged_warehouse)$/i;
// Inbound: Lost_Inbound reimbursements of a SKU are allocated to its missing shipment lines, oldest first.
function allocateInbound(shipments,reimbursements){
 const pools=new Map();
 for(const r of reimbursements.filter(r=>INBOUND.test(String(r.reason||'').trim())).sort(byDate)){
  if(!pools.has(r.sku))pools.set(r.sku,{qty:0,amount:0,ids:[]});const p=pools.get(r.sku);p.qty+=N(r.qty);p.amount+=N(r.amount);p.ids.push(r.reimbursementId);
 }
 // Plain delivery state for each shipment line, from Amazon's own counts.
 for(const s of shipments)s.deliveryState=s.check==='MISSING'?'ناقص بعد قفل الشحنة':s.check==='Received more'?'استلام أكثر من المرسل':s.check==='Matched'?'اتسلم بالكامل':s.received>0?'تحت الاستلام':'في الطريق لأمازون';
 for(const s of shipments){s.reimbursedQty=0;s.reimbursedAmount=0;s.receivedElsewhere=0;s.openMissing=s.missing||0;s.claimStatus=s.missing?'لم يتم التعويض':'';s.reimbursementIds='';}
 // Amazon often receives a short unit against another shipment of the same SKU ("Received more"): those surplus
 // units settle missing ones first, before reimbursements.
 const surplus=new Map();for(const s of shipments)if(s.check==='Received more')surplus.set(s.sku,(surplus.get(s.sku)||0)+Math.max(0,(s.received||0)-(s.shipped||0)));
 for(const s of [...shipments].filter(s=>s.missing>0).sort(byDate)){
  const extra=Math.min(s.openMissing,surplus.get(s.sku)||0);if(extra){surplus.set(s.sku,surplus.get(s.sku)-extra);s.receivedElsewhere=extra;s.openMissing-=extra;}
  const p=pools.get(s.sku);
  if(p&&p.qty>0&&s.openMissing>0){const take=Math.min(s.openMissing,p.qty),share=p.qty?p.amount*take/p.qty:0;p.qty-=take;p.amount-=share;s.reimbursedQty=take;s.reimbursedAmount=r2(share);s.openMissing-=take;s.reimbursementIds=p.ids.join('، ');}
  s.claimStatus=!s.openMissing?(s.reimbursedQty?'تم التعويض':'اتسلم في شحنة تانية'):s.reimbursedQty||s.receivedElsewhere?'تعويض جزئي':'لم يتم التعويض';
 }
 for(const s of shipments)s.openMissingValue=s.openMissing&&s.costKnown!==false?r2(s.openMissing*N(s.unitCost)):s.openMissing?null:0;
}
// Warehouse: units Amazon lost (ledger reason M, net of found F) or damaged (E) against Lost/Damaged_Warehouse paid.
function warehouseClaims(ledger,reimbursements,inventory){
 const rows=new Map(),row=(sku,src={})=>{if(!rows.has(sku))rows.set(sku,{sku,account:src.account,asin:src.asin||'',name:src.name||'',lost:0,found:0,damaged:0,reimbursedQty:0,reimbursedAmount:0,ids:[],lastDate:''});return rows.get(sku);};
 for(const l of ledger||[]){
  if(l.event!=='Adjustments'||!['M','F','E'].includes(l.reason))continue;
  const x=row(l.sku,l);if(l.reason==='M')x.lost-=N(l.qty);if(l.reason==='F')x.found+=N(l.qty);if(l.reason==='E')x.damaged-=N(l.qty);if(String(l.date)>x.lastDate)x.lastDate=l.date;
 }
 for(const r of reimbursements||[]){
  if(!WAREHOUSE.test(String(r.reason||'').trim()))continue;
  const x=row(r.sku,r);x.reimbursedQty+=N(r.qty);x.reimbursedAmount+=N(r.amount);if(r.reimbursementId)x.ids.push(r.reimbursementId);if(String(r.date)>x.lastDate)x.lastDate=r.date;
 }
 const product=new Map((inventory||[]).filter(i=>!i.duplicate).map(i=>[i.sku,i]));
 return [...rows.values()].map(x=>{
  const p=product.get(x.sku),lost=Math.max(0,x.lost-x.found),owed=lost+Math.max(0,x.damaged),open=Math.max(0,owed-x.reimbursedQty);
  const costKnown=!!p&&p.costKnown!==false;
  return {id:x.account+':'+x.sku,account:x.account,sku:x.sku,asin:x.asin||p?.asin||'',name:x.name||p?.name||'',date:x.lastDate||null,lostQty:lost,foundQty:x.found,damagedQty:Math.max(0,x.damaged),owedQty:owed,
   reimbursedQty:x.reimbursedQty,reimbursedAmount:r2(x.reimbursedAmount),openQty:open,unitCost:costKnown?N(p.cost):null,openValue:open?(costKnown?r2(open*N(p.cost)):null):0,
   warehouseDamagedNow:p?.amzWarehouseDamaged||0,status:status(owed,x.reimbursedQty),reimbursementIds:x.ids.join('، ')};
 }).filter(x=>x.owedQty||x.reimbursedQty);
}
// Known values are summed; rows without a cost are counted, never turned into zero.
const valued=(rows,f)=>({value:r2(sum(rows.filter(r=>f(r)!==null&&f(r)!==undefined),f)),unknown:rows.filter(r=>f(r)===null||f(r)===undefined).length});
// One summary for the overview and the business report.
function claimsSummary(d){
 const unsellable=(d.returns||[]).filter(r=>!r.sellable);
 // Amazon pays for units its warehouse or carrier damaged (claim); customer damage and defects are the seller's loss.
 const claimable=unsellable.filter(r=>r.claim),ownLoss=unsellable.filter(r=>!r.claim);
 const paid=r=>['Reimbursed','Partial Reimbursement'].includes(r.claimStatus)||r.reimbursedQty>0;
 const openClaims=claimable.filter(r=>r.claimStatus!=='Reimbursed'),openLoss=valued(openClaims.map(r=>({v:r.costKnown===false?null:Math.max(0,r.qty-(r.reimbursedQty||0))*(r.unitCost||0)})),x=>x.v);
 const missing=(d.shipments||[]).filter(s=>s.missing>0),warehouse=d.warehouseClaims||[];
 const noRefund=(d.refunds||[]).filter(r=>r.source==='No refund issued');
 const wOpen=valued(warehouse.filter(r=>r.openQty),r=>r.openValue),iOpen=valued(missing.filter(s=>s.openMissing),s=>s.openMissingValue),own=valued(ownLoss,r=>r.costKnown===false?null:r.loss);
 return {
  returns:{total:sum(d.returns||[],r=>r.qty),sellable:sum((d.returns||[]).filter(r=>r.sellable),r=>r.qty),unsellable:sum(unsellable,r=>r.qty),
   claimable:sum(claimable,r=>r.qty),reimbursed:sum(claimable.filter(paid),r=>r.reimbursedQty||r.qty),reimbursedAmount:r2(sum(unsellable,r=>r.reimbursement)),notReimbursed:sum(openClaims,r=>Math.max(0,r.qty-(r.reimbursedQty||0))),
   openLoss:openLoss.value,openLossUnknown:openLoss.unknown,ownLossUnits:sum(ownLoss,r=>r.qty),ownLoss:own.value,ownLossUnknown:own.unknown,review:sum(unsellable.filter(r=>r.reimbStatus==='Needs Review'),r=>r.qty),
   noRefund:sum(noRefund,r=>r.qty),noRefundValue:r2(sum(noRefund,r=>r.estimatedAmount))},
  warehouse:{skus:warehouse.length,lost:sum(warehouse,r=>r.lostQty),damaged:sum(warehouse,r=>r.damagedQty),reimbursed:sum(warehouse,r=>r.reimbursedQty),reimbursedAmount:r2(sum(warehouse,r=>r.reimbursedAmount)),open:sum(warehouse,r=>r.openQty),openValue:wOpen.value,openValueUnknown:wOpen.unknown},
  inbound:{lines:missing.length,missing:sum(missing,s=>s.missing),receivedElsewhere:sum(missing,s=>s.receivedElsewhere),reimbursed:sum(missing,s=>s.reimbursedQty),reimbursedAmount:r2(sum(missing,s=>s.reimbursedAmount)),open:sum(missing,s=>s.openMissing),openValue:iOpen.value,openValueUnknown:iOpen.unknown},
 };
}
// Everything Amazon lost, damaged or refunded without the item coming back, that it has not reimbursed yet: one list,
// one row per open case, valued at the product cost. "status" tells whether to open a case now or wait.
const RETURN_WINDOW_DAYS=45,AUTO_REIMBURSE_DAYS=30;
function unreimbursed(d,today=new Date().toISOString().slice(0,10)){
 const age=date=>date?Math.max(0,Math.round((Date.parse(today)-Date.parse(date))/86400000)):null;
 const cost=(account,sku)=>{const p=(d.inventory||[]).find(i=>i.account===account&&i.sku===sku&&!i.duplicate);return p&&p.costKnown!==false&&Number.isFinite(Number(p.cost))?Number(p.cost):null;};
 const value=(qty,unit)=>unit===null||unit===undefined?null:r2(qty*unit);
 const rows=[];
 for(const s of d.shipments||[])if(s.openMissing>0){const unit=s.costKnown===false?null:N(s.unitCost);
  rows.push({id:'inbound:'+s.id,type:'ناقص في شحنة لأمازون',account:s.account,date:s.date,reference:s.po,sku:s.sku,asin:s.asin||'',name:s.title||'',qty:s.openMissing,unitCost:unit,value:value(s.openMissing,unit),reimbursedQty:s.reimbursedQty||0,reimbursedAmount:s.reimbursedAmount||0,
   status:s.check==='MISSING'?'افتح حالة':'استنى قفل الشحنة',detail:s.deliveryState||'',source:'shipments',filter:{field:'po',value:s.po}});}
 for(const w of d.warehouseClaims||[])if(w.openQty>0){const days=age(w.date);
  rows.push({id:'warehouse:'+w.id,type:'ضاع أو اتلف في مخزن أمازون',account:w.account,date:w.date,reference:'',sku:w.sku,asin:w.asin,name:w.name,qty:w.openQty,unitCost:w.unitCost,value:w.openValue,reimbursedQty:w.reimbursedQty,reimbursedAmount:w.reimbursedAmount,
   status:days!==null&&days<AUTO_REIMBURSE_DAYS?'أمازون ممكن تعوّض تلقائي':'افتح حالة',detail:'ضاع '+w.lostQty+' · اتلف '+w.damagedQty+' · اتلقى '+w.foundQty,source:'warehouse-claims',filter:{field:'sku',value:w.sku}});}
 for(const r of d.returns||[]){const open=Math.max(0,N(r.qty)-N(r.reimbursedQty));if(!r.claim||!open)continue;const unit=r.costKnown===false?null:N(r.unitCost);
  rows.push({id:'return:'+r.id,type:'مرتجع اتلف عند أمازون أو الناقل',account:r.account,date:r.date,reference:r.orderId,sku:r.sku,asin:r.asin,name:r.name,qty:open,unitCost:unit,value:value(open,unit),reimbursedQty:N(r.reimbursedQty),reimbursedAmount:N(r.reimbursement),
   status:'افتح حالة',detail:[r.disposition,r.reason].filter(Boolean).join(' · '),source:'claims',filter:{field:'orderId',value:r.orderId}});}
 // The customer was refunded and the item never came back: Amazon owes the item once the return window has passed.
 const paid=new Set((d.reimbursements||[]).filter(r=>r.orderId).map(r=>r.account+'|'+r.orderId+'|'+r.sku));
 for(const r of d.refunds||[]){if(r.status!=='No return received'||r.counted===false||paid.has(r.account+'|'+r.orderId+'|'+r.sku)||N(r.reimbursed)>0)continue;
  const qty=N(r.qty)>0?N(r.qty):1,unit=cost(r.account,r.sku),days=age(r.date);
  rows.push({id:'refund:'+r.id,type:'العميل استرد والمنتج ما رجعش',account:r.account,date:r.date,reference:r.orderId,sku:r.sku,asin:r.asin||'',name:r.name||'',qty,unitCost:unit,value:value(qty,unit),reimbursedQty:0,reimbursedAmount:0,
   status:days!==null&&days<RETURN_WINDOW_DAYS?'العميل لسه في مهلة الإرجاع':'افتح حالة',detail:'مبلغ الاسترداد '+r2(Math.abs(N(r.amount))),source:'refunds',filter:{field:'orderId',value:r.orderId}});}
 for(const row of rows)row.ageDays=age(row.date);
 return rows.sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
}
module.exports={allocateInbound,warehouseClaims,claimsSummary,unreimbursed};
