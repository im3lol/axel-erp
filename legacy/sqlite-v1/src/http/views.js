// API view definitions; storage is injected to keep transport configuration separate.
module.exports = function createViews(store) {
const c = (k, label, t = 's', edit) => ({ k, label, t, edit });
const VIEWS = {
  inventory: {
    // everything about the stock comes from Amazon; cost comes from the product sheet, price from the Amazon listing
    cols: [c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('stock', 'المخزون عند أمازون', 'n'), c('amzAvailable', 'متاح للبيع', 'n'), c('amzReserved', 'بيتنقل / بيتجهّز', 'n'), c('amzUnfulfillable', 'تالف', 'n'), c('amzResearching', 'قيد البحث', 'n'), c('amzInbound', 'في الطريق لأمازون', 'n'),
      c('cost', 'التكلفة', 'm'), c('price', 'سعر البيع (أمازون)', 'm'), c('stockValue', 'قيمة المخزون بالتكلفة', 'm'), c('duplicate', 'مكرر في الشيت'), c('country', 'البلد'), c('link', 'الرابط', 'l')],
    rows: d => d.inventory,
  },
  orders: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الطلب'), c('status', 'الحالة'), c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('itemPrice', 'سعر البيع', 'm'), c('unitCost', 'تكلفة الوحدة', 'm'), c('totalCost', 'إجمالي التكلفة', 'm'), c('city', 'المدينة')],
    rows: d => d.orders,
  },
  returns: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الطلب'), c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('disposition', 'الحالة'), c('reason', 'السبب'), c('category', 'التصنيف'), c('salesDeduction', 'قيمة بيع المرتجع', 'm'), c('returnedCost', 'تكلفة المرتجع', 'm'), c('stockAction', 'إجراء المخزون'), c('reimbursement', 'التعويض', 'm'), c('reimbStatus', 'حالة التعويض'), c('loss', 'الخسارة', 'm'), c('comments', 'تعليق العميل')],
    rows: d => d.returns,
  },
  refunds: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الطلب'), c('account', 'الحساب'), c('sku', 'SKU'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('amount', 'المبلغ المخصوم', 'm'), c('status', 'الحالة'), c('reimbursed', 'تعويض أمازون', 'm'), c('source', 'المصدر')],
    rows: d => d.refunds,
  },
  claims: {
    cols: [c('date', 'تاريخ المرتجع', 'd'), c('orderId', 'رقم الطلب'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('disposition', 'الحالة'), c('reason', 'السبب'), c('claimCost', 'التكلفة', 'm'), c('claimReimbursed', 'المُعوَّض فعلياً', 'm'), c('claimStatus', 'حالة المطالبة'), c('note', 'ملاحظات', 's', 's')],
    rows: d => { const notes = store.getNotes('claim'); return d.returns.filter(r => r.claim).map(r => ({ ...r, note: notes.get(r.ukey) || '' })); },
  },
  losses: {
    cols: [c('date', 'التاريخ', 'd'), c('account', 'الحساب'), c('orderId', 'رقم الطلب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('reason', 'السبب'), c('qty', 'الكمية', 'n'), c('loss', 'مبلغ الخسارة', 'm')],
    rows: d => d.losses,
  },
  reimbursements: {
    cols: [c('date', 'تاريخ الموافقة', 'd'), c('reimbursementId', 'رقم التعويض'), c('caseId', 'رقم الحالة'), c('orderId', 'رقم الطلب'), c('account', 'الحساب'), c('reason', 'السبب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('amount', 'المبلغ', 'm'), c('productCost', 'تكلفة المنتج', 'm')],
    rows: d => d.reimbursements,
  },
  expenses: {
    cols: [c('date', 'التاريخ', 'd'), c('account', 'الحساب'), c('type', 'النوع'), c('status', 'الحالة'), c('category', 'التصنيف'), c('description', 'الوصف'), c('amount', 'المبلغ', 'm'), c('orderId', 'رقم الطلب'), c('sku', 'SKU')],
    rows: d => d.expenses,
  },
  shipments: {
    cols: [c('account', 'الحساب'), c('date', 'التاريخ', 'd'), c('po', 'رقم الشحنة', 's', 's'), c('sku', 'SKU'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('title', 'المنتج'), c('shipped', 'مُرسل', 'n'), c('received', 'مُستلم', 'n', 'n'), c('problem', 'مشكلة', 'n', 'n'), c('transit', 'في الطريق', 'n'), c('check', 'النتيجة'), c('missing', 'ناقص', 'n'), c('lossValue', 'قيمة الناقص', 'm'), c('status', 'حالة أمازون'), c('source', 'المصدر'), c('unitCost', 'تكلفة الوحدة', 'm'), c('total', 'الإجمالي', 'm')],
    rows: d => d.shipments,
  },
  ledger: {
    cols: [c('date', 'التاريخ', 'd'), c('account', 'الحساب'), c('sku', 'SKU'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('eventAr', 'الحركة'), c('qty', 'الكمية', 'n'), c('disposition', 'الحالة'), c('reason', 'كود السبب'), c('reasonAr', 'السبب'), c('fc', 'المخزن'), c('reference', 'المرجع')],
    rows: d => d.ledger,
  },
  reorder: {
    cols: [c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('stock', 'المخزون عند أمازون', 'n'), c('amzInbound', 'في الطريق لأمازون', 'n'), c('country', 'البلد'), c('link', 'الرابط', 'l'), c('ordered', 'تم الطلب', 's', 's')],
    rows: d => { const notes = store.getNotes('reorder'); return d.inventory.filter(i => i.stock <= 1 && i.asin !== '').map(i => ({ ...i, ordered: notes.get(i.sku) || '' })); },
  },
  removals: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الأمر'), c('type', 'النوع'), c('status', 'الحالة'), c('sku', 'SKU'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('disposition', 'الحالة'), c('requested', 'مطلوب', 'n'), c('cancelled', 'ملغي', 'n'), c('disposed', 'مُعدَم', 'n'), c('shipped', 'مشحون', 'n'), c('inProcess', 'قيد التنفيذ', 'n'), c('fee', 'الرسوم', 'm')],
    rows: d => d.removals,
  },
};

return VIEWS;
};
