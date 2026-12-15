const text=v=>String(v??'').trim();
const number=v=>v!==null&&v!==undefined&&text(v)!==''&&Number.isFinite(Number(v))?Number(v):null;
const statuses={SHIPPED:'Shipped',UNSHIPPED:'Unshipped',PARTIALLY_SHIPPED:'PartiallyShipped',PENDING:'Pending',PENDING_AVAILABILITY:'PendingAvailability',INVOICE_UNCONFIRMED:'InvoiceUnconfirmed',CANCELLED:'Cancelled',UNFULFILLABLE:'Unfulfillable'};
const stamp=v=>{if(!v||!Number.isFinite(Date.parse(v)))throw Error('تاريخ الطلب في Orders API غير صالح');return new Date(v).toISOString();};
function normalizeOrder(order,account,marketplace){
 if(!order||!text(order.orderId)||!Array.isArray(order.orderItems)||!order.orderItems.length)throw Error('استجابة Orders API بدون طلب أو بنود صالحة');
 if(order.salesChannel?.marketplaceId!==marketplace)throw Error('سوق الطلب لا يطابق سوق الحساب');
 if(!['AMAZON','NON_AMAZON'].includes(order.salesChannel?.channelName))throw Error('قناة الطلب غير معروفة');
 const seen=new Set(),created=stamp(order.createdTime),updated=stamp(order.lastUpdatedTime);
 // A replacement ships a free unit for an earlier order; Amazon links it in associatedOrders (returned by default).
 const replacementOf=(Array.isArray(order.associatedOrders)?order.associatedOrders:[]).find(a=>a?.associationType==='REPLACEMENT_ORIGINAL_ID'&&text(a.orderId))?.orderId||'';
 return order.orderItems.map(item=>{
  if(!text(item.orderItemId)||seen.has(item.orderItemId))throw Error('معرّف بند الطلب مفقود أو متكرر');seen.add(item.orderItemId);
  const sku=text(item.product?.sellerSku),asin=text(item.product?.asin),qty=number(item.quantityOrdered);
  if(!sku||!asin||!Number.isSafeInteger(qty)||qty<0)throw Error('كود أو كمية بند الطلب غير صالحة');
  const parts=item.proceeds?.breakdowns||[];
  if(!Array.isArray(parts))throw Error('تفاصيل مبالغ الطلب غير صالحة');
  const currencies=new Set(parts.map(b=>b.subtotal?.currencyCode).filter(Boolean));
  if(currencies.size>1||[...currencies].some(c=>c!=='EGP'))throw Error('عملة بند الطلب تحتاج مراجعة قبل إدخالها في تقارير EGP');
  const amount=type=>{const found=parts.filter(b=>b.type===type);if(!found.length)return null;const values=found.map(b=>number(b.subtotal?.amount));if(values.some(v=>v===null))throw Error('مبلغ غير صالح في Orders API');return values.reduce((a,b)=>a+b,0);};
  const retail=item.product?.price?.unitPrice,retailAmount=number(retail?.amount);
  const retailUnitPrice=retail?.currencyCode==='EGP'&&retailAmount!==null&&retailAmount>=0?{amount:retailAmount,currencyCode:'EGP'}:null;
  const fulfilled=number(item.fulfillment?.quantityFulfilled),unfulfilled=number(item.fulfillment?.quantityUnfulfilled);
  if([fulfilled,unfulfilled].some(n=>n!==null&&(!Number.isSafeInteger(n)||n<0))||fulfilled>qty||unfulfilled>qty)throw Error('كميات شحن الطلب غير متسقة');
  const status=statuses[order.fulfillment?.fulfillmentStatus]||text(order.fulfillment?.fulfillmentStatus)||'Unknown';
  const cancelled=status==='Cancelled'||!!item.cancellation?.cancellationExecution?.cancelledBy;
  const partial=fulfilled>0&&fulfilled<qty;
  const itemStatus=partial?'PartialShipment':cancelled?'Cancelled':fulfilled===qty&&qty>0?'Shipped':fulfilled===0?'Unshipped':status==='Shipped'?'Shipped':'Unshipped';
  // A replacement carries no proceeds: its price is a real zero, not a missing amount.
  const freeReplacement=!!replacementOf&&amount('ITEM')===null;
  return {'amazon-order-id':text(order.orderId),'merchant-order-id':text(order.orderAliases?.find(a=>a.aliasType==='SELLER_ORDER_ID')?.aliasId),'purchase-date':created,'last-updated-date':updated,'order-status':status,'item-status':itemStatus,'sales-channel':order.salesChannel.channelName==='NON_AMAZON'?'Non-Amazon':order.salesChannel.marketplaceName||'Amazon.eg','fulfillment-channel':order.fulfillment?.fulfilledBy==='AMAZON'?'Amazon':order.fulfillment?.fulfilledBy==='MERCHANT'?'Merchant':'',sku,asin,'product-name':text(item.product?.title),quantity:qty,'item-price':freeReplacement?0:amount('ITEM'),'shipping-price':freeReplacement?0:amount('SHIPPING'),'item-promotion-discount':amount('DISCOUNT'),currency:[...currencies][0]||'EGP',account,
   ...(replacementOf?{'replacement-of':text(replacementOf)}:{}),
   _ordersApi:{version:'2026-01-01',orderItemId:text(item.orderItemId),marketplace,updatedAt:updated,partialShipment:partial,quantityFulfilled:fulfilled,quantityUnfulfilled:unfulfilled,proceeds:item.proceeds||null,retailUnitPrice}};
 });
}
// Plan an entire order before writing any line. Never guess occurrence order for
// duplicate SKUs, and never replace a report row with a different product.
// Identical lines of one SKU (same quantity and price, no API item ID saved yet), as many from the API as saved rows:
// they are interchangeable, so they are paired in a stable order instead of being sent to review.
function pairIdentical(incoming,existing){
 const pairs=new Map(),known=r=>existing.some(e=>e.data._ordersApi?.orderItemId===r._ordersApi.orderItemId);
 const fresh=incoming.filter(r=>!known(r));
 for(const sku of new Set(fresh.map(r=>r.sku))){
  const lines=fresh.filter(r=>r.sku===sku);if(lines.length<2)continue;
  const [first]=lines,same=r=>r.quantity===first.quantity&&r['item-price']===first['item-price']&&r.asin===first.asin;
  if(!lines.every(same)||first['item-price']===null)continue;
  const saved=existing.filter(old=>!old.data._ordersApi&&old.data.sku===sku&&(!old.data.asin||old.data.asin===first.asin));
  if(saved.length!==lines.length||!saved.every(old=>Number(old.data.quantity)===first.quantity&&number(old.data['item-price'])===first['item-price']))continue;
  const byId=[...saved].sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  const byItem=[...lines].sort((a,b)=>String(a._ordersApi.orderItemId).localeCompare(String(b._ordersApi.orderItemId),undefined,{numeric:true}));
  byItem.forEach((row,i)=>pairs.set(row,byId[i]));
 }
 return pairs;
}
function matchOrder(incoming,existing){
 const available=new Set(existing),plan=[],identical=pairIdentical(incoming,existing);
 for(const row of incoming){
  const mapped=existing.filter(old=>old.data._ordersApi?.orderItemId===row._ordersApi.orderItemId);
  if(mapped.length>1)throw Error('معرّف بند API مرتبط بأكثر من سجل');
  let candidate=mapped[0]||identical.get(row);
  if(candidate&&(candidate.data.sku!==row.sku||candidate.data.asin&&candidate.data.asin!==row.asin))throw Error('تغيّر كود المنتج لنفس معرّف بند API');
  if(!candidate){
   const possible=[...available].filter(old=>!old.data._ordersApi&&old.data.sku===row.sku&&(!old.data.asin||old.data.asin===row.asin));
   if(possible.length===1){const peers=incoming.filter(r=>r.sku===row.sku&&!existing.some(e=>e.data._ordersApi?.orderItemId===r._ordersApi.orderItemId));if(peers.length>1){const exact=peers.filter(r=>r.quantity===Number(possible[0].data.quantity)&&r['item-price']===number(possible[0].data['item-price']));if(exact.length!==1||exact[0]!==row)throw Error('بنود SKU متكررة؛ تعذّر اختيار البند القديم');}candidate=possible[0];}
   else if(possible.length>1){const exact=possible.filter(old=>Number(old.data.quantity)===row.quantity&&number(old.data['item-price'])===row['item-price']);if(exact.length===1)candidate=exact[0];else throw Error('بنود SKU متكررة؛ تعذّر تحديد بند الطلب بدقة');}
  }
  if(candidate&&!available.has(candidate))throw Error('أكثر من بند API يطابق نفس السجل');
  if(candidate)available.delete(candidate);
  plan.push({row,existing:candidate||null});
 }
 if(available.size)throw Error('بنود التقرير لا تظهر بالكامل في استجابة API؛ يلزم مراجعة المطابقة');
 return plan;
}
module.exports={normalizeOrder,matchOrder};
