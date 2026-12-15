const {test}=require('node:test'),assert=require('node:assert/strict');
const logic=require('../src/logic'),{classifyOrder}=require('../src/order-sales');
const date='2026-11-01',product={account:'Axel',sku:'A',asin:'ASIN',cost:20,price:999};
const order=(id,extra={})=>({account:'Axel',sku:'A',asin:'ASIN',ukey:id,'amazon-order-id':id,'purchase-date':date,'order-status':'Shipped','item-status':'Shipped','sales-channel':'Amazon.eg',quantity:2,'item-price':100,...extra});
const metric=(d,key)=>logic.dashboard(d,date,date).find(r=>r.metric===key).total;
test('sales read the Amazon line total once; only shipped sale lines enter both revenue and cost',()=>{
 const rows=[order('sale'),order('item-cancel',{'item-status':'Cancelled'}),order('order-cancel',{'order-status':'Cancelled'}),order('external',{'sales-channel':'Non-Amazon','item-price':''}),order('pending',{'order-status':'Pending','item-status':'Unshipped','item-price':''}),order('shipping',{'order-status':'Shipping','item-status':'Unshipped'}),order('zero',{quantity:0})];
 const d=logic.build({products:[product],orders:rows});assert.equal(d.orders.length,7);assert.equal(metric(d,'Gross Sales'),100);assert.equal(metric(d,'Units Sold'),2);assert.equal(metric(d,'Orders Product Cost'),40);assert.equal(metric(d,'Net Profit'),60);assert.equal(d.orders.find(o=>o.orderId==='item-cancel').cancelled,true);assert.equal(d.orders.find(o=>o.orderId==='external').salesTreatment,'non_amazon');assert.equal(d.orders[0].itemPrice,100,'sheet/listing price must not replace the order price');
});
test('item-level shipment supports partial orders and explicit delivered states, not unshipped siblings',()=>{
 assert.equal(classifyOrder(order('a',{'order-status':'PartiallyShipped'})).salesIncluded,true);
 assert.equal(classifyOrder(order('b',{'order-status':'PartiallyShipped','item-status':'Unshipped'})).salesIncluded,false);
 assert.equal(classifyOrder(order('c',{'order-status':'Shipped - Delivered to Buyer','item-status':''})).salesIncluded,true);
 assert.equal(classifyOrder(order('d',{'order-status':'Shipped','item-status':'Unshipped'})).salesIncluded,false);
});
test('missing shipped price stays unknown; real zero is valid; unknown states block certification',()=>{
 const build=r=>logic.build({products:[product],orders:[r]});
 assert.equal(metric(build(order('missing',{'item-price':''})),'Gross Sales'),null);
 assert.equal(metric(build(order('zero',{'item-price':0})),'Gross Sales'),0);
 const review=build(order('review',{'order-status':'FutureStatus','item-status':''}));assert.equal(review.orders[0].salesTreatment,'review');for(const m of ['Gross Sales','Orders Product Cost','Units Sold','Net Profit'])assert.equal(metric(review,m),null,m);
});
test('recognition does not change frozen costs and matching never crosses sellers',()=>{
 const d=logic.build({products:[product,{...product,account:'Novena',cost:40}],orders:[order('a'),order('b',{account:'Novena','item-price':200}),order('c',{'sales-channel':'Non-Amazon'})],orderCosts:new Map([['a',15],['c',9]])});
 assert.equal(metric(d,'Gross Sales'),300);assert.equal(metric(d,'Orders Product Cost'),110);assert.equal(d.orders.find(o=>o.orderId==='c').unitCost,9);
});
test('refunds for explicitly excluded sales remain visible but are not deducted as marketplace sales',()=>{
 const d=logic.build({products:[product],orders:[order('external',{'sales-channel':'Non-Amazon'})],transactions:[{account:'Axel','order id':'external',sku:'A',asin:'ASIN','date/time':date,type:'Refund','product sales':-50}]});
 assert.equal(d.refunds.length,1);assert.equal(d.refunds[0].counted,false);assert.equal(metric(d,'Return Sales Deduction'),0);assert.equal(metric(d,'Net Profit'),null,'unreconciled external refund remains a review issue');
});
