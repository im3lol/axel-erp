const {test}=require('node:test');
const assert=require('node:assert/strict');
const {productLifecycle}=require('../src/product-lifecycle');
const A='Axel',B='Novena';
const d={
 inventory:[{account:A,sku:'S',asin:'X',name:'Brush',cost:100,amzAvailable:7,amzReserved:1,amzUnfulfillable:2,amzResearching:0,amzInbound:3,stock:10,stockValue:1000},{account:B,sku:'S',cost:1,stock:99}],
 shipments:[{account:A,sku:'S',po:'FBA1',date:'2026-10-01',shipped:10,received:10,transit:0,missing:0,lossValue:0,check:'Matched'},
  {account:A,sku:'S',po:'FBA2',date:'2026-11-01',shipped:5,received:2,transit:3,missing:0,lossValue:0,check:'Receiving'},
  {account:A,sku:'S',po:'FBA3',date:'2026-09-01',shipped:4,received:3,transit:0,missing:1,lossValue:100,check:'MISSING'},
  {account:B,sku:'S',po:'X',shipped:50,received:0,transit:50}],
 orders:[{account:A,sku:'S',orderId:'O1',date:'2026-10-05',qty:2,itemPrice:500,totalCost:200,productFound:true,salesIncluded:true,shipped:true,status:'Shipped'},
  {account:A,sku:'S',orderId:'O2',date:'2026-10-06',qty:1,itemPrice:250,totalCost:100,productFound:true,cancelled:true,status:'Cancelled'}],
 returns:[{account:A,sku:'S',orderId:'O1',date:'2026-10-20',qty:1,sellable:true,reimbursedQty:0,loss:0},{account:A,sku:'S',orderId:'O1',date:'2026-10-21',qty:1,sellable:false,disposition:'CUSTOMER_DAMAGED',reimbursedQty:0,loss:100}],
 refunds:[{account:A,sku:'S',status:'No return received',qty:1,amount:-250}],
 reimbursements:[{account:A,sku:'S',orderId:'',reason:'Lost_Warehouse',qty:1,cashQty:1,inventoryQty:0,amount:90,date:'2026-10-25'},{account:A,sku:'S',orderId:'O1',reason:'CustomerReturn',qty:1,cashQty:1,inventoryQty:0,amount:80,date:'2026-10-26'}],
 removals:[{account:A,sku:'S',orderId:'R1',date:'2026-11-02',type:'Return',disposition:'Unsellable',requested:1,shipped:0,disposed:0,inProcess:1,cancelled:0,fee:5}],
 ledger:[{account:A,sku:'S',event:'Adjustments',reason:'M',reasonAr:'اتفقد في المخزن',qty:-1,date:'2026-10-24'}],
};
test('lifecycle of one SKU stays inside its account',()=>{
 const l=productLifecycle(d,{account:A,sku:'S'});
 assert.equal(l.found,true);
 assert.deepEqual([l.inbound.shipped,l.inbound.received,l.inbound.inTransit,l.inbound.missing],[19,15,3,1]);
 assert.deepEqual(l.inbound.byState,{received:1,transit:1,missing:1});
 assert.deepEqual([l.sold.units,l.sold.value,l.sold.cancelledUnits],[2,500,1]);
 assert.deepEqual([l.returned.backToStock,l.returned.unsellable,l.returned.refundedWithoutReturn.units],[1,1,1]);
 assert.equal(l.reimbursed.inventory.amount,90);assert.equal(l.reimbursed.inventory.reasons[0].reason,'ضاع في مخزن أمازون');
 assert.equal(l.reimbursed.order.amount,80);
 assert.equal(l.removed.inProcess,1);assert.equal(l.unsellableOpen,1);
 assert.deepEqual(l.stock,{available:7,reserved:1,unsellable:2,researching:0,inbound:3,total:10,value:1000});
 assert.equal(l.timeline[0].kind,'removal');
 assert.deepEqual(l.salesByMonth,[{month:'2026-10',units:2,value:500}]);
});
test('an unknown SKU is reported as not found',()=>{
 assert.equal(productLifecycle(d,{account:A,sku:'NOPE'}).found,false);
});
