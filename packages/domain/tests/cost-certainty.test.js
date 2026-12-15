const{test}=require('node:test');const assert=require('node:assert/strict');const logic=require('../src/logic');
test('unknown cost stays incomplete while a genuine zero and frozen historical cost remain known',()=>{
 const order=sku=>({account:'Axel',sku,ukey:sku,'amazon-order-id':sku,'purchase-date':'2026-11-11','order-status':'Shipped',quantity:1,'item-price':100});
 const d=logic.build({products:[{account:'Axel',sku:'ZERO',asin:'ASIN-ZERO',cost:0,costKnown:true,quantity:1}],orders:[order('UNKNOWN'),order('ZERO'),order('FROZEN')],orderCosts:new Map([['FROZEN',25]])});
 assert.equal(d.orders.find(o=>o.sku==='UNKNOWN').productFound,false);assert.equal(d.orders.find(o=>o.sku==='ZERO').productFound,true);assert.equal(d.orders.find(o=>o.sku==='ZERO').unitCost,0);assert.equal(d.orders.find(o=>o.sku==='FROZEN').productFound,true);assert.equal(d.orders.find(o=>o.sku==='FROZEN').unitCost,25);
 assert.equal(logic.goods(d,'2026-11-01','2026-11-30').find(r=>r.metric==='Cost of Units Sold').total,null);
 const reimb=logic.build({products:[],reimbursements:[{account:'Axel',sku:'MISSING',ukey:'missing-reimbursement','reimbursement-id':'R1','approval-date':'2026-11-11','amount-total':100,'quantity-reimbursed-total':1,reason:'WarehouseLost'}]});assert.equal(reimb.reimbursements[0].productFound,false,'unknown reimbursement costs must not be frozen as genuine zeros');
});
