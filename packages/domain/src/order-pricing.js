const {isSalesOrder}=require('./order-sales');
const number=v=>v!==null&&v!==undefined&&String(v).trim()!==''&&Number.isFinite(Number(v))?Number(v):null;
function pricing(raw,state){
 const actual=number(raw['item-price']),qty=number(raw.quantity),retail=raw._ordersApi?.retailUnitPrice;
 const referenceUnitPrice=retail?.currencyCode==='EGP'&&number(retail.amount)!==null&&Number(retail.amount)>=0?Number(retail.amount):null;
 const waiting=state.salesTreatment==='pending'||state.shippingState==='partial';
 const eligible=isSalesOrder(state),estimatedItemPrice=eligible&&waiting&&actual===null&&qty!==null&&Number.isSafeInteger(qty)&&qty>=0&&referenceUnitPrice!==null?Math.round((referenceUnitPrice*qty+Number.EPSILON)*100)/100:null;
 const paymentPending=/^(Pending|PendingAvailability)$/i.test(state.status);
 if(state.replacementOf&&actual===0)return {referenceUnitPrice,estimatedItemPrice:null,priceStatus:'استبدال بسعر صفر',priceReason:'طلب استبدال للطلب '+state.replacementOf+'؛ لا يوجد مبلغ بيع، وتكلفة الوحدة البديلة خسارة على الطلب الأصلي.'};
 const priceStatus=!eligible?'خارج المبيعات':actual!==null?'مبلغ Amazon متاح':estimatedItemPrice!==null?'تقديري من Amazon':paymentPending?'بانتظار مبلغ Amazon':'مبلغ غير متاح';
 const priceReason=!eligible?'ملغي أو Non-Amazon؛ لا يدخل تقرير المبيعات.':actual!==null?'مبلغ البند من بيانات الطلب في Amazon.':(paymentPending?'حالة الطلب Pending: تأكيد الدفع معلق؛ Unshipped هي حالة شحن البند فقط. ':'Amazon لم يُرجع مبلغ بيع البند بعد. ')+(estimatedItemPrice!==null?'التقدير = سعر الوحدة المرجعي في استجابة الطلب × الكمية؛ قد يختلف بسبب الخصومات والضرائب، ويستخدم في الربحية المتوقعة فقط.':'لا يوجد تقدير موثوق متاح؛ تتم إعادة قراءة تفاصيل الطلب.');
 return {referenceUnitPrice,estimatedItemPrice,priceStatus,priceReason};
}
module.exports={pricing};
