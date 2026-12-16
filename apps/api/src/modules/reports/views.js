// API view definitions; storage is injected to keep transport configuration separate.
module.exports = function createViews(store) {
const c = (k, label, t = 's', edit) => ({ k, label, t, edit });
const VIEWS = {
  inventory: {
    // everything about the stock comes from Amazon; cost comes from the product sheet, price from the Amazon listing
    // Quantities carry Amazon's FBA Inventory names so they match Seller Central.
    cols: [c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('stock', 'المخزون عند أمازون (Total)', 'n'),
      c('amzAvailable', 'متاح للبيع (Fulfillable)', 'n'), c('amzReserved', 'محجوز للنقل والتجهيز (Reserved)', 'n'), c('amzUnfulfillable', 'تالف (Unfulfillable)', 'n'),
      c('amzCustomerDamaged', 'تالف من العميل (Customer Damaged)', 'n'), c('amzWarehouseDamaged', 'تالف في المخزن (Warehouse Damaged)', 'n'), c('amzDistributorDamaged', 'تالف من المورد (Distributor Damaged)', 'n'), c('amzCarrierDamaged', 'تالف من الناقل (Carrier Damaged)', 'n'), c('amzDefective', 'معيب (Defective)', 'n'), c('amzExpired', 'منتهي الصلاحية (Expired)', 'n'),
      c('amzResearching', 'قيد البحث (Researching)', 'n'), c('amzInbound', 'في الطريق لأمازون (Inbound)', 'n'), c('amzInboundWorking', 'Inbound Working', 'n'), c('amzInboundShipped', 'Inbound Shipped', 'n'), c('amzInboundReceiving', 'Inbound Receiving', 'n'),
      c('cost', 'تكلفة الوحدة', 'm'), c('stockValue', 'قيمة المخزون بالتكلفة', 'm'), c('availableValue', 'قيمة المتاح للبيع', 'm'), c('unsellableValue', 'قيمة التالف', 'm'), c('reservedValue', 'قيمة المحجوز', 'm'), c('researchingValue', 'قيمة قيد البحث', 'm'), c('inboundValue', 'قيمة اللي في الطريق', 'm'),
      c('price', 'سعر البيع (أمازون)', 'm'), c('duplicate', 'مكرر في الشيت'), c('country', 'البلد'), c('link', 'الرابط', 'l')],
    rows: d => d.inventory,
  },
  orders: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الطلب'), c('status', 'حالة الطلب والدفع'), c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('itemPrice', 'مبلغ البيع المؤكد', 'm'), c('unitCost', 'تكلفة الوحدة', 'm'), c('totalCost', 'إجمالي تكلفة البند', 'm'), c('city', 'المدينة')],
    rows: d => d.orders,
  },
  returns: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الطلب'), c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('disposition', 'الحالة'), c('reason', 'السبب'), c('category', 'التصنيف'), c('salesDeduction', 'قيمة بيع المرتجع', 'm'), c('returnedCost', 'تكلفة المرتجع', 'm'), c('stockAction', 'إجراء المخزون'), c('reimbursement', 'التعويض', 'm'), c('reimbStatus', 'حالة التعويض'),c('reimbursedQty','الوحدات المعوضة','n'),c('reimbursementLink','أساس الربط'),c('reimbursementIds','أرقام التعويض'),c('orderLinkStatus','الطلب الأصلي'), c('loss', 'الخسارة', 'm'), c('comments', 'تعليق العميل'), c('replacementStatus', 'استبدال'), c('replacementOrderId', 'طلب الاستبدال')],
    rows: d => d.returns,
  },
  refunds: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الطلب'), c('account', 'الحساب'), c('sku', 'SKU'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('amount', 'المبلغ المخصوم', 'm'), c('status', 'الحالة'), c('estimatedAmount', 'قيمة البيع غير المستردة', 'm'), c('reimbursed', 'تعويض أمازون', 'm'), c('source', 'المصدر')],
    rows: d => d.refunds,
  },
  claims: {
    cols: [c('date', 'تاريخ المرتجع', 'd'), c('orderId', 'رقم الطلب'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('disposition', 'الحالة'), c('reason', 'السبب'), c('claimCost', 'التكلفة', 'm'), c('claimReimbursed', 'المُعوَّض فعلياً', 'm'), c('claimStatus', 'حالة المطالبة'),c('reimbursementLink','أساس الربط'),c('reimbursementIds','أرقام التعويض'),c('reimbursedQty','الوحدات المعوضة','n'), c('note', 'ملاحظات', 's', 's')],
    rows: async d => { const notes = await store.getNotes('claim'); return d.returns.filter(r => r.claim).map(r => ({ ...r, note: notes.get(r.ukey) || '' })); },
  },
  // Units Amazon lost (ledger M net of found F) or damaged (E) in its warehouses, against Lost/Damaged_Warehouse paid.
  'warehouse-claims': {
    cols: [c('date', 'آخر حركة', 'd'), c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('lostQty', 'ضاع في المخزن (Misplaced)', 'n'), c('foundQty', 'اتلقى (Found)', 'n'), c('damagedQty', 'اتلف عند أمازون (Damaged)', 'n'), c('owedQty', 'مستحق تعويض', 'n'),
      c('reimbursedQty', 'اتعوّض (Lost/Damaged_Warehouse)', 'n'), c('reimbursedAmount', 'مبلغ التعويض', 'm'), c('openQty', 'بدون تعويض', 'n'), c('unitCost', 'تكلفة الوحدة', 'm'), c('openValue', 'قيمة غير المعوَّض', 'm'), c('warehouseDamagedNow', 'Warehouse Damaged حاليًا', 'n'), c('status', 'حالة التعويض'), c('reimbursementIds', 'أرقام التعويض')],
    rows: d => d.warehouseClaims || [],
  },
  losses: {
    cols: [c('date', 'التاريخ', 'd'), c('account', 'الحساب'), c('orderId', 'رقم الطلب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('reason', 'السبب'), c('qty', 'الكمية', 'n'), c('loss', 'مبلغ الخسارة', 'm')],
    // Return losses and disposal losses side by side; the reason column tells them apart.
    rows: d => [...d.losses, ...(d.disposals || [])],
  },
  reimbursements: {
    cols: [c('date', 'تاريخ الموافقة', 'd'), c('reimbursementId', 'رقم التعويض'), c('caseId', 'رقم الحالة'),c('originalReimbursementId','التعويض الأصلي'),c('returnLinkStatus','ربط المرتجع'),c('cashQty','وحدات تعويض نقدي','n'),c('inventoryQty','وحدات تعويض مخزني','n'), c('orderId', 'رقم الطلب'), c('account', 'الحساب'), c('reason', 'السبب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('name', 'المنتج'), c('qty', 'الكمية', 'n'), c('amount', 'المبلغ', 'm'), c('productCost', 'تكلفة المنتج', 'm')],
    rows: d => d.reimbursements,
  },
  // Expense lines as Amazon's payments report has them: every line Amazon recorded (released or still deferred), on
  // the Cairo day Amazon recorded it, with each line's fees split the way the overview card adds them up (commission,
  // Pick & Pack, shipping, COD, ...). Costs are positive; money Amazon paid you is negative. Expected fees of orders
  // Amazon has not recorded yet are not in Amazon's report and not here.
  expenses: {
    // Amazon's fee columns exactly as Amazon's report prints them (negative = charged); "amount" is the line's cost.
    cols: [c('date', 'التاريخ (أمازون · بتوقيت مصر)', 'd'), c('account', 'الحساب'), c('type', 'type'), c('status', 'Transaction Status'), c('category', 'التصنيف'), c('description', 'description'), c('orderId', 'order id'), c('sku', 'sku'), c('settlementId', 'settlement id'),
      c('sellingFees', 'selling fees', 'm'), c('fbaFees', 'fba fees', 'm'), c('otherTransactionFees', 'other transaction fees', 'm'), c('other', 'other', 'm'), c('amount', 'المصروف في السطر (موجب = تكلفة)', 'm'), c('source', 'المصدر')],
    rows: d => (d.payments || []).filter(p => p.fees && Object.values(p.fees).some(v => v)).map((p, i) => {
      const t = p.t, r = x => x == null ? null : Math.round(x * 100) / 100, n = v => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) ? x : 0; };
      return { id: 'exp:' + (t.id ?? i), date: p.amazonDate, account: t.account, type: t.type, status: p.released ? 'Released' : 'Deferred', category: p.category, description: t.description || '', orderId: t['order id'] || '', sku: t.sku || '', settlementId: t['settlement id'] || '', amount: r(p.cost),
        source: t.source === 'settlement' ? 'تسوية Amazon' : t.source === 'finances' ? 'Finances API' : 'تقرير مرفوع',
        sellingFees: r(n(t['selling fees'])), fbaFees: r(n(t['fba fees'])), otherTransactionFees: r(n(t['other transaction fees'])), other: r(n(t.other)),
        // Not columns: what the overview's expenses card adds up for this line (see routes expenseBreakdown).
        _fees: p.fees, _category: p.category, _cost: p.cost };
    }),
  },
  // Amazon's payments (Date Range transaction) report, line for line: every money line on the Cairo day Amazon first
  // recorded it (Amazon selects the period by local days and prints UTC times), with Amazon's own columns and its
  // Transaction Status (Released / Deferred).
  'amazon-payments': {
    cols: [c('amazonDate', 'التاريخ (بتوقيت مصر)', 'd'), c('amazonTime', 'date/time (UTC)'), c('status', 'Transaction Status'), c('account', 'الحساب'), c('settlementId', 'settlement id'), c('type', 'type'), c('orderId', 'order id'), c('sku', 'sku'), c('description', 'description'), c('quantity', 'quantity', 'n'),
      c('productSales', 'product sales', 'm'), c('shippingCredits', 'shipping credits', 'm'), c('promotionalRebates', 'promotional rebates', 'm'), c('sellingFees', 'selling fees', 'm'), c('fbaFees', 'fba fees', 'm'), c('otherTransactionFees', 'other transaction fees', 'm'), c('other', 'other', 'm'), c('total', 'total', 'm'),
      c('source', 'المصدر')],
    rows: d => (d.payments || []).map((p, i) => {
      const t = p.t, n = v => { const x = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) && String(v ?? '').trim() !== '' ? x : 0; };
      return { id: 'pay:' + (t.id ?? i), account: t.account, amazonDate: p.amazonDate, amazonTime: p.amazonAt ? p.amazonAt.slice(0, 16).replace('T', ' ') : '', status: p.released ? 'Released' : 'Deferred', settlementId: t['settlement id'] || '', type: t.type, orderId: t['order id'] || '', sku: t.sku || '', description: t.description || '', quantity: n(t.quantity),
        productSales: n(t['product sales']), shippingCredits: n(t['shipping credits']), promotionalRebates: n(t['promotional rebates']), sellingFees: n(t['selling fees']), fbaFees: n(t['fba fees']), otherTransactionFees: n(t['other transaction fees']), other: n(t.other), total: n(t.total),
        source: t.source === 'settlement' ? 'تسوية Amazon' : t.source === 'finances' ? 'Finances API' : 'تقرير مرفوع',
        // Not columns: what the overview's expenses card adds up for this line (see routes expenseBreakdown).
        _fees: p.fees, _category: p.category, _cost: p.cost };
    }),
  },
  shipments: {
    cols: [c('account', 'الحساب'), c('date', 'التاريخ', 'd'), c('po', 'رقم الشحنة', 's', 's'), c('sku', 'SKU'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('title', 'المنتج'), c('shipped', 'مُرسل', 'n'), c('received', 'مُستلم', 'n', 'n'), c('problem', 'مشكلة', 'n', 'n'), c('transit', 'في الطريق', 'n'), c('deliveryState', 'حالة الوصول'), c('check', 'النتيجة'), c('missing', 'ناقص', 'n'), c('lossValue', 'قيمة الناقص', 'm'), c('receivedElsewhere', 'اتسلم في شحنة تانية', 'n'), c('reimbursedQty', 'الناقص المعوَّض (Lost_Inbound)', 'n'), c('reimbursedAmount', 'مبلغ تعويض الناقص', 'm'), c('openMissing', 'ناقص بدون تعويض', 'n'), c('openMissingValue', 'قيمة الناقص بدون تعويض', 'm'), c('claimStatus', 'حالة التعويض'), c('status', 'حالة أمازون'), c('source', 'المصدر'), c('unitCost', 'تكلفة الوحدة', 'm'), c('total', 'الإجمالي', 'm')],
    rows: d => d.shipments,
  },
  ledger: {
    cols: [c('date', 'التاريخ', 'd'), c('account', 'الحساب'), c('sku', 'SKU'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('eventAr', 'الحركة'), c('qty', 'الكمية', 'n'), c('disposition', 'الحالة'), c('reason', 'كود السبب'), c('reasonAr', 'السبب'), c('fc', 'المخزن'), c('reference', 'المرجع')],
    rows: d => d.ledger,
  },
  reorder: {
    cols: [c('account', 'الحساب'), c('sku', 'SKU'), c('asin', 'ASIN'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('stock', 'المخزون عند أمازون', 'n'), c('amzInbound', 'في الطريق لأمازون', 'n'), c('country', 'البلد'), c('link', 'الرابط', 'l'), c('ordered', 'تم الطلب', 's', 's')],
    rows: async d => { const notes = await store.getNotes('reorder'); return d.inventory.filter(i => i.stock <= 1 && i.asin !== '').map(i => ({ ...i, ordered: notes.get(i.account+"::"+i.sku) || '' })); },
  },
  removals: {
    cols: [c('date', 'التاريخ', 'd'), c('orderId', 'رقم الأمر'), c('type', 'النوع'), c('status', 'الحالة'), c('sku', 'SKU'), c('fnsku', 'FNSKU'), c('name', 'المنتج'), c('disposition', 'الحالة'), c('requested', 'مطلوب', 'n'), c('cancelled', 'ملغي', 'n'), c('disposed', 'مُعدَم', 'n'), c('shipped', 'مشحون', 'n'), c('inProcess', 'قيد التنفيذ', 'n'), c('fee', 'رسوم تقرير السحب', 'm'),c('asin','ASIN'),c('unitCost','تكلفة مرجعية للوحدة','m'),c('shippedValue','قيمة المنقول المرجعية','m'),c('disposedValue','قيمة الإعدام المرجعية','m'),c('ledgerQty','وحدات حركة المخزون المرتبطة','n'),c('ledgerStatus','مطابقة المخزون'),c('costReview','المعالجة المالية'),c('feeTreatment','احتساب الرسوم')],
    rows: d => d.removals,
  },
};

return VIEWS;
};

