const {test}=require('node:test');
const assert=require('node:assert/strict');
const {orderEconomics}=require('../src/order-economics');
const {orderChanges,orderEvent}=require('../src/order-history');
const item={active:true,qty:2,itemPrice:1000,totalCost:400,sku:'A'};
const sale={source:'settlement',type:'Order',sku:'A','settlement id':'S1','product sales':'1000','shipping credits':'0','selling fees':'-150','fba fees':'-60','other transaction fees':'0',other:'0',total:'790'};

test('settled sale: value, fees, net, cost and final net',()=>{
 const e=orderEconomics({items:[item],transactions:[sale]});
 assert.equal(e.sale.value,1000);assert.equal(e.sale.feesTotal,-210);assert.equal(e.sale.net,790);
 assert.deepEqual(e.sale.fees.map(f=>[f.label,f.amount]),[['عمولة البيع',-150],['رسوم FBA والشحن',-60]]);
 assert.equal(e.cost.product,400);assert.equal(e.finalNet,390);assert.equal(e.complete,true);
});

test('unsettled sale keeps fees and net unknown instead of guessing',()=>{
 const e=orderEconomics({items:[item]});
 assert.equal(e.sale.expectedValue,1000);assert.equal(e.sale.net,null);assert.equal(e.finalNet,null);assert.equal(e.complete,false);
});

test('a hand-uploaded line is replaced by the settlement line for the same SKU',()=>{
 const e=orderEconomics({items:[item],transactions:[sale,{...sale,source:'',total:'999'}]});
 assert.equal(e.sale.net,790);
});

test('sellable return: refund, retained fees and recovered cost',()=>{
 const refund={source:'settlement',type:'Refund',sku:'A','product sales':'-500','selling fees':'120','other transaction fees':'-30',total:'-410'};
 const e=orderEconomics({items:[item],transactions:[sale,refund],returns:[{qty:1,sellable:true,unitCost:200}]});
 assert.equal(e.refund.refunded,-500);assert.equal(e.refund.feesTotal,90);assert.equal(e.refund.net,-410);
 assert.equal(e.units.backToStock,1);assert.equal(e.cost.recovered,200);
 // 790 - 410 - 400 + 200
 assert.equal(e.finalNet,180);
});

test('unsellable return reimbursed in cash, and a refund without a physical return',()=>{
 const e=orderEconomics({items:[item],transactions:[sale],returns:[{qty:1,sellable:false,unitCost:200,reimbursedQty:1,salesDeduction:500}],reimbursements:[{amount:180,cashQty:1,inventoryQty:0}],refunds:[{status:'No return received',qty:1}]});
 assert.equal(e.units.unsellable,1);assert.equal(e.units.notReturned,1);assert.equal(e.reimbursed.cash,180);
 assert.equal(e.refund.estimated,true);assert.equal(e.refund.net,-500);assert.equal(e.complete,false);
});

test('order history records only real changes',()=>{
 const before={'amazon-order-id':'1','order-status':'Pending','item-price':'10',quantity:'1'};
 assert.deepEqual(orderChanges(before,{...before,'item-price':'10.00'}),[]);
 const changes=orderChanges(before,{...before,'order-status':'Shipped',_ordersApi:{quantityFulfilled:1}});
 assert.deepEqual(changes.map(c=>[c.field,c.before,c.after]),[['order-status','Pending','Shipped'],['_ordersApi.quantityFulfilled',null,'1']]);
 assert.equal(orderEvent({workspaceId:'w',accountId:'a',lineKey:'k',before,after:before,source:'x'}),null);
 const created=orderEvent({workspaceId:'w',accountId:'a',lineKey:'k',before:null,after:{...before,'last-updated-date':'bad'},source:'x'});
 assert.equal(created.change_type,'created');assert.equal(created.amazon_time,null);
});
