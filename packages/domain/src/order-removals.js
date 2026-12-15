const clean=value=>String(value??'').trim();
// This is a navigation/classification link only. Removal reports and the ledger
// remain authoritative for quantities, fees and inventory movements.
function linkOrderRemovals(orders,removals){
 const index=new Map();
 for(const row of removals){
  if(!clean(row.account)||!clean(row.orderId))continue;
  const key=JSON.stringify([row.account,row.orderId]);
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(row);
 }
 for(const order of orders){
  order.removalLinkStatus='غير منطبق';order.removalReference='';order.removalRecordIds=[];
  if(!/^non[\s-]*amazon$/i.test(clean(order.salesChannel)))continue;
  const candidates=[...new Set([order.orderId,order.merchantOrderId].filter(Boolean))].flatMap(ref=>index.get(JSON.stringify([order.account,ref]))||[]);
  const matches=[...new Set(candidates)].filter(row=>{
   const sku=clean(order.sku),fnsku=clean(order.fnsku);
   // A shared ASIN alone cannot identify a removal line. Reject conflicting codes.
   if(sku&&clean(row.sku)&&sku!==clean(row.sku))return false;
   if(fnsku&&clean(row.fnsku)&&fnsku!==clean(row.fnsku))return false;
   return !!(sku&&sku===clean(row.sku)||fnsku&&fnsku===clean(row.fnsku));
  });
  const refs=[...new Set(matches.map(row=>row.orderId))];
  if(refs.length!==1){order.removalLinkStatus=refs.length?'ربط ملتبس':'أمر سحب غير مطابق';continue;}
  order.removalLinkStatus='مسحوبات مرتبطة';order.removalReference=refs[0];
  order.removalRecordIds=[...new Set(matches.map(row=>row.id).filter(id=>id!=null))];
  order.salesTreatmentLabel=order.cancelled?'مسحوبات ملغاة':'مسحوبات';
  order.salesReason='مرتبط بأمر سحب '+refs[0]+' بنفس الحساب وكود المنتج؛ ليس بيعًا، وتُتابع الكمية والرسوم من سجل المسحوبات'+(order.cancelled?' · بند الطلب ملغى':'');
 }
 return orders;
}
module.exports={linkOrderRemovals};
