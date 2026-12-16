const{test}=require('node:test');const assert=require('node:assert/strict');const logic=require('../src/logic');
test('unknown or zero cost stays incomplete while a frozen historical cost remains known',()=>{
 const order=sku=>({account:'Axel',sku,ukey:sku,'amazon-order-id':sku,'purchase-date':'2026-11-11','order-status':'Shipped',quantity:1,'item-price':100});
 const d=logic.build({products:[{account:'Axel',sku:'ZERO',asin:'ASIN-ZERO',cost:0,costKnown:false,quantity:1}],orders:[order('UNKNOWN'),order('ZERO'),order('FROZEN')],orderCosts:new Map([['FROZEN',25]])});
 assert.equal(d.orders.find(o=>o.sku==='UNKNOWN').productFound,false);assert.equal(d.orders.find(o=>o.sku==='ZERO').productFound,false);assert.equal(d.orders.find(o=>o.sku==='FROZEN').productFound,true);assert.equal(d.orders.find(o=>o.sku==='FROZEN').unitCost,25);
 assert.equal(logic.goods(d,'2026-11-01','2026-11-30').find(r=>r.metric==='Cost of Units Sold').total,null);
 const reimb=logic.build({products:[],reimbursements:[{account:'Axel',sku:'MISSING',ukey:'missing-reimbursement','reimbursement-id':'R1','approval-date':'2026-11-11','amount-total':100,'quantity-reimbursed-total':1,reason:'WarehouseLost'}]});assert.equal(reimb.reimbursements[0].productFound,false,'unknown reimbursement costs must not be frozen as genuine zeros');
});
test('a cost frozen at zero is ignored, the current product cost is used instead',()=>{
 const d=logic.build({products:[{account:'Axel',sku:'P1',asin:'A1',cost:40,costKnown:true,quantity:1}],orders:[{account:'Axel',sku:'P1',ukey:'O1','amazon-order-id':'O1','purchase-date':'2026-11-11','order-status':'Shipped',quantity:1,'item-price':100}],reimbursements:[{account:'Axel',sku:'P1',ukey:'R1','reimbursement-id':'R1','approval-date':'2026-11-11','amount-total':50,'quantity-reimbursed-total':1,reason:'WarehouseLost'}],orderCosts:new Map([['O1',0],['reimb|R1',0]])});
 const order=d.orders.find(o=>o.ukey==='O1'),reimb=d.reimbursements.find(r=>r.ukey==='R1');
 assert.equal(order.unitCost,40);assert.equal(order.costFrozen,false);
 assert.equal(reimb.cost,40);assert.equal(reimb.costFrozen,false);
});
