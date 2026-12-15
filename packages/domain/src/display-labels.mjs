// Display labels only. API queries, stored values, identifiers and exports retain their original codes.
export const statusLabels={Pending:'بانتظار تأكيد الدفع',PendingAvailability:'بانتظار التوفر',Unshipped:'لم يُشحن',PartiallyShipped:'شُحن جزئيًا',Shipped:'تم الشحن',Delivered:'تم التسليم',Cancelled:'ملغى',Canceled:'ملغى',Unfulfillable:'يتعذّر تنفيذه',WORKING:'قيد التجهيز',READY_TO_SHIP:'جاهز للشحن',SHIPPED:'تم الشحن',IN_TRANSIT:'في الطريق',DELIVERED:'تم التسليم',CHECKED_IN:'وصل مركز الاستلام',RECEIVING:'قيد الاستلام',CLOSED:'مغلق',CANCELLED:'ملغى',DELETED:'محذوف',ERROR:'خطأ',running:'قيد التنفيذ',pending:'قيد الانتظار',queued:'في قائمة الانتظار',completed:'مكتمل',failed:'فشل',cancelled:'ملغى',Completed:'مكتمل',Processing:'قيد المعالجة'};
export const sourceLabels={orders:'الطلبات',shipment:'الشحنات',shipments:'الشحنات',fbastock:'مخزون Amazon',stock:'المخزون',listing:'أسعار المنتجات',prices:'الأسعار',transactions:'التسويات',settlements:'التسويات',returns:'المرتجعات',ledger:'حركة المخزون',reimbursements:'التعويضات',removals:'الإزالات','sync-error':'تعذّر التحديث','sync-complete':'اكتملت المزامنة'};
const dispositions={SELLABLE:'صالح للبيع',UNSELLABLE:'غير صالح للبيع',CUSTOMER_DAMAGED:'تلف لدى العميل',CARRIER_DAMAGED:'تلف أثناء النقل',WAREHOUSE_DAMAGED:'تلف في المستودع',DISTRIBUTOR_DAMAGED:'تلف لدى المورّد',DEFECTIVE:'معيب',EXPIRED:'منتهي الصلاحية'};
export const currencyLabel=value=>value==='EGP'?'ج.م':String(value??'');
export function statusTone(value){
 const code=String(value??'').toLowerCase();
 if(['cancelled','canceled','failed','error','ملغى','ناقصة','need claim','missing'].includes(code))return 'danger';
 if(['pending','pendingavailability','running','processing','queued','in_progress','in_transit','partiallyshipped','غير مقروء','غير متاحة','قيد الانتظار'].includes(code))return 'warning';
 if(['shipped','delivered','closed','completed','matched','تم الشحن','تم التسليم','مقروء','متاحة'].includes(code))return 'success';
 return 'neutral';
}
export function fieldLabels(key){
 if(key==='shippingState')return {shipped:'مشحون',unshipped:'بانتظار الشحن',partial:'مشحون جزئيًا',review:'تحتاج مراجعة'};
 if(['status','itemStatus'].includes(key))return statusLabels;
 if(['kind','type','source'].includes(key))return sourceLabels;
 if(key==='disposition')return dispositions;
 if(key==='country')return {US:'أمريكا (US)',UK:'بريطانيا (UK)',GB:'بريطانيا (GB)',EG:'مصر (EG)',Egypt:'مصر (Egypt)',Germany:'ألمانيا (Germany)',DE:'ألمانيا (DE)',Japan:'اليابان (Japan)',JP:'اليابان (JP)',Paris:'باريس (Paris)'};
 if(key==='check')return {Matched:'مطابق',MISSING:'ناقص','Need Claim':'يحتاج مطالبة'};
 if(['currency','foreignCurrency','costCurrency'].includes(key))return {EGP:'ج.م'};
 if(['claimStatus','reimbStatus'].includes(key))return {'Need Claim':'يحتاج مطالبة','Needs Review':'يحتاج مراجعة','Reimbursed':'تعويض كامل بالوحدات','Partial Reimbursement':'تعويض جزئي','No Reimbursement':'لا يوجد تعويض مرتبط','No Claim Needed':'لا يحتاج مطالبة'};
 if(key==='stockAction')return {'Return To Stock':'إعادة إلى المخزون','Do Not Return To Stock':'لا يُعاد للمخزون المتاح'};
 return {};
}
export function valueLabel(key,value,labels){const code=String(value),known=fieldLabels(key);return labels&&Object.hasOwn(labels,code)?labels[code]:Object.hasOwn(known,code)?known[code]:String(value??'—');}
export function localizedColumns(columns){return columns.map(col=>({...col,labels:{...fieldLabels(col.k),...col.labels},label:col.label.replace(/\bEGP\b/g,'ج.م')}));}
