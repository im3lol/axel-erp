const {isSalesOrder}=require('./order-sales');
// Projection only: do not change source rows, inventory movements or frozen costs.
function forecastData(data){
 return {...data,orders:data.orders.filter(isSalesOrder).map(row=>({...row,...(row.salesKnown===false&&Number.isFinite(row.estimatedItemPrice)?{itemPrice:row.estimatedItemPrice,salesKnown:true,salesEstimate:true,salesSource:'تقدير: سعر الوحدة المرجعي من Orders API × الكمية'}:{}),salesIncluded:true,salesTreatment:row.shipped?'sale':'pending',salesReason:row.shipped?row.salesReason:'طلب غير مشحون بالكامل؛ محسوب كتوقع بإتمامه'}))};
}
function stages(data,from,to){
 const rows=data.orders.filter(r=>isSalesOrder(r)&&r.date>=from&&r.date<=to);
 return ['shipped','waiting'].map(stage=>{
  const items=rows.filter(r=>stage==='shipped'?r.shippingState==='shipped':r.shippingState!=='shipped');
  const missingSales=items.filter(r=>r.salesKnown===false||!Number.isFinite(r.itemPrice)).length;
  const missingCosts=items.filter(r=>r.quantityKnown===false||r.qty!==0&&!(r.costFrozen||r.productFound)).length;
  const sales=missingSales?null:items.reduce((n,r)=>n+r.itemPrice,0),cost=missingCosts?null:items.reduce((n,r)=>n+r.totalCost,0);
  return {stage,lines:items.length,estimatedLines:items.filter(r=>r.salesEstimate).length,orders:new Set(items.map(r=>r.account+'::'+r.orderId)).size,sales,cost,margin:sales===null||cost===null?null:sales-cost,missingSales,missingCosts};
 });
}
const notice='توقع يفترض إتمام كل طلبات Amazon غير الملغاة، بما فيها المنتظرة والجزئية. عند غياب مبلغ البيع للمنتظر نستخدم سعر الوحدة المرجعي في استجابة الطلب × الكمية كتقدير معلّم بوضوح؛ قد يختلف عن المبلغ النهائي بسبب الخصومات والضرائب. الحساب يستخدم التكلفة الحالية أو المحفوظة والرسوم والمصروفات المسجلة فقط. رسوم الشحن والبيع المستقبلية غير المسجلة والمرتجعات المستقبلية ليست مقدّرة هنا؛ النتيجة ليست ربحًا محققًا أو صافي تحصيل نهائي.';
module.exports={forecastData,stages,notice};
