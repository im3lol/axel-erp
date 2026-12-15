// Revenue eligibility comes from Amazon order/item state, never from a sheet price.
const text=value=>String(value??'').trim();
const labels={sale:'مبيعات مشحونة',pending:'بانتظار الشحن',cancelled:'ملغى',non_amazon:'خارج مبيعات Amazon',zero_quantity:'بدون كمية',review:'تحتاج مراجعة الحالة'};
function classifyOrder(raw){
 const status=text(raw['order-status']),itemStatus=text(raw['item-status']),salesChannel=text(raw['sales-channel']);
 const cancelled=/^cancelled$|^canceled$/i.test(status)||/^cancelled$|^canceled$/i.test(itemStatus);
 const nonAmazon=/^non[\s_-]*amazon$/i.test(salesChannel);
 const shipped=!cancelled&&(/^shipped$/i.test(itemStatus)||!itemStatus&&/^shipped(?:\s*-.*)?$/i.test(status));
 const quantity=raw.quantity,zero=quantity!=null&&text(quantity)!==''&&Number(quantity)===0;
 let salesTreatment,salesReason;
 if(raw._ordersApi?.partialShipment){salesTreatment='review';salesReason='شحن جزئي لبند واحد؛ يلزم مراجعة توزيع المبلغ على الكمية المشحونة قبل اعتماد الربح';}
 else if(cancelled){salesTreatment='cancelled';salesReason=/^cancelled$|^canceled$/i.test(itemStatus)?'بند الطلب ملغي؛ مستبعد حتى لو الطلب ككل مشحون':'الطلب ملغي؛ لا يُحتسب بيعًا';}
 else if(nonAmazon){salesTreatment='non_amazon';salesReason='قناة التقرير Non-Amazon؛ لا تُحتسب ضمن مبيعات متجر Amazon';}
 else if(zero){salesTreatment='zero_quantity';salesReason='كمية البند صفر؛ لا يُحتسب بيعًا';}
 else if(shipped&&text(raw['replacement-of'])){salesTreatment='sale';salesReason='طلب استبدال للطلب '+text(raw['replacement-of'])+': سعر صفر مؤكد، وتكلفة الوحدة البديلة تُحتسب';}
 else if(shipped){salesTreatment='sale';salesReason=raw._ordersApi?'بند مشحون؛ مبلغ البيع من ITEM proceeds في Amazon Orders API':'بند مشحون؛ مبلغ البيع من item-price في تقرير Amazon';}
 else if(/^(pending|unshipped|shipping|partiallyshipped|invoiceunconfirmed|pendingavailability)(?:\s*-.*)?$/i.test(status)||/^unshipped$/i.test(itemStatus)){salesTreatment='pending';salesReason='البند لم يُشحن بعد؛ يدخل تقرير المبيعات ولا يُحتسب ضمن الربح المحقق';}
 else{salesTreatment='review';salesReason='حالة الشحن غير معروفة أو متعارضة؛ راجع بيانات Amazon قبل اعتماد المبيعات';}
 return {status,itemStatus,salesChannel,cancelled,shipped,shippingState:raw._ordersApi?.partialShipment?'partial':shipped?'shipped':salesTreatment==='pending'?'unshipped':'review',salesTreatment,salesReason,salesIncluded:salesTreatment==='sale',replacementOf:text(raw['replacement-of'])||null,salesSource:raw._ordersApi?'Amazon Orders API 2026 · ITEM proceeds':'Amazon Reports API · item-price'};
}
// Legacy derived fixtures can omit classification, but raw imports always classify.
// An unclassified row that still says Cancelled is not a sale either.
const isSale=row=>row.salesIncluded===undefined?!row.cancelled&&!/^cancel+ed$/i.test(text(row.status)):row.salesIncluded;
const needsReview=row=>row.salesTreatment==='review';
const saleCandidate=row=>isSale(row)||needsReview(row);
const isSalesOrder=row=>!row.cancelled&&!/^cancelled$|^canceled$/i.test(text(row.status))&&!/^cancelled$|^canceled$/i.test(text(row.itemStatus))&&!/^non[\s_-]*amazon$/i.test(text(row.salesChannel));
module.exports={classifyOrder,isSale,needsReview,saleCandidate,labels,isSalesOrder};
