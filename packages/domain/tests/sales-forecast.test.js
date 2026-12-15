const {test}=require('node:test'),assert=require('node:assert/strict');
const logic=require('../src/logic'),{forecastData,stages}=require('../src/sales-forecast'),{isSalesOrder}=require('../src/order-sales');
const date='2026-11-15',product={account:'Axel',sku:'A',asin:'ASIN',cost:20,price:999};
const order=(id,extra={})=>({account:'Axel',sku:'A',asin:'ASIN',ukey:id,'amazon-order-id':id,'purchase-date':date,'order-status':'Shipped','item-status':'Shipped','sales-channel':'Amazon.eg',quantity:2,'item-price':100,...extra});
const metric=(d,key)=>logic.dashboard(d,date,date).find(r=>r.metric===key).total;
test('pending retail-price estimates are explicit, quantity adjusted, and never become actual sales; proceeds replace estimates when available',()=>{
 const retail={retailUnitPrice:{amount:75,currencyCode:'EGP'}};
 const build=(extra={})=>logic.build({products:[product],orders:[order('waiting',{'order-status':'Pending','item-status':'Unshipped','item-price':null,_ordersApi:retail,...extra})]});
 const actual=build(),projected=forecastData(actual);assert.equal(actual.orders[0].estimatedItemPrice,150);assert.equal(actual.orders[0].priceStatus,'تقديري من Amazon');assert.match(actual.orders[0].priceReason,/تأكيد الدفع/);assert.equal(actual.orders[0].salesKnown,false);assert.equal(metric(actual,'Gross Sales'),0);assert.equal(metric(projected,'Gross Sales'),150);assert.equal(metric(projected,'Net Profit'),110);assert.equal(projected.orders[0].salesEstimate,true);assert.equal(stages(projected,date,date)[1].estimatedLines,1);
 assert.equal(metric(forecastData(build({'item-price':130})),'Gross Sales'),130,'actual item proceeds win over unit-price estimates');
 assert.equal(build({'item-price':0}).orders[0].estimatedItemPrice,null,'a real zero is not missing');
 assert.equal(build({'order-status':'Shipped','item-status':'Shipped'}).orders[0].estimatedItemPrice,null,'never estimate a shipped missing price');
 for(const extra of [{'order-status':'Canceled'},{'item-status':'Cancelled'},{'sales-channel':'Non-Amazon'}, {quantity:''}])assert.equal(build(extra).orders[0].estimatedItemPrice,null);
 assert.equal(metric(forecastData(build({'order-status':'Unshipped'})),'Gross Sales'),150);
});
test('sales scope excludes both cancellation states and every Non-Amazon spelling, while retaining waiting orders',()=>{
 for(const row of [{status:'Cancelled'},{itemStatus:'Canceled'},{salesChannel:'Non-Amazon'},{salesChannel:'non_amazon'},{salesChannel:' Non Amazon '},{cancelled:true}])assert.equal(isSalesOrder(row),false);
 for(const row of [{status:'Pending'},{status:'Unshipped'},{status:'PartiallyShipped'},{status:'Shipped'},{status:'FutureState'},{qty:0}])assert.equal(isSalesOrder(row),true);
});
test('projection adds waiting and partial orders once without changing actual profit, inventory or frozen costs',()=>{
 const data=logic.build({products:[product],orders:[order('shipped'),order('waiting',{'order-status':'Pending','item-status':'Unshipped','item-price':200}),order('partial',{'order-status':'PartiallyShipped','item-status':'Unshipped','item-price':300,_ordersApi:{partialShipment:true}}),order('cancel',{'item-status':'Cancelled'}),order('removal',{'sales-channel':'Non-Amazon'})],orderCosts:new Map([['waiting',15]])});
 const before=structuredClone(data),projection=forecastData(data);
 assert.equal(metric(data,'Gross Sales'),null,'partial actual recognition requires review');
 assert.equal(metric(projection,'Gross Sales'),600);assert.equal(metric(projection,'Orders Product Cost'),110);assert.equal(metric(projection,'Net Profit'),490);assert.equal(projection.orders.length,3);
 assert.deepEqual(data,before);assert.strictEqual(projection.inventory,data.inventory);assert.equal(projection.orders.find(o=>o.orderId==='waiting').unitCost,15);
 assert.deepEqual(stages(projection,date,date).map(s=>[s.stage,s.lines,s.sales,s.cost,s.margin]),[['shipped',1,100,40,60],['waiting',2,500,70,430]]);
});
test('missing pending price or cost blocks its projected metric; real zero is valid and actual shipped totals stay unchanged',()=>{
 const build=r=>logic.build({products:[product],orders:[order('shipped'),r]});
 const data=build(order('waiting',{'order-status':'Pending','item-status':'Unshipped','item-price':''})),projected=forecastData(data);
 assert.equal(metric(data,'Gross Sales'),100);assert.equal(metric(projected,'Gross Sales'),null);assert.equal(metric(projected,'Net Profit'),null);assert.equal(stages(projected,date,date)[1].sales,null);assert.equal(stages(projected,date,date)[1].missingSales,1);
 assert.equal(metric(forecastData(build(order('waiting',{'order-status':'Pending','item-status':'Unshipped','item-price':0}))),'Gross Sales'),100);
 const noCost=forecastData(logic.build({orders:[order('waiting',{'order-status':'Unshipped','item-status':'Unshipped'})]}));assert.equal(metric(noCost,'Orders Product Cost'),null);assert.equal(stages(noCost,date,date)[1].cost,null);
});
