const {test}=require('node:test');const assert=require('node:assert/strict');
const {createCostReference}=require('../src/cost-reference');const logic=require('../src/logic');
const products=[{account:'A',asin:'ASIN',sku:'USSKU',fnsku:'FN',country:'US',cost:10},{account:'A',asin:'ASIN',sku:'UKSKU',country:'UK',cost:20}];
test('explicit country resolves all ASIN aliases; missing country and conflicting country fail closed',()=>{
 assert.equal(createCostReference(products)('USSKU','').costKnown,false);
 const selected=[{asin:'ASIN',mode:'country',country:'UK'}];
 assert.equal(createCostReference(products,[],selected)('','','FN').cost,20);
 assert.equal(createCostReference(products.filter(p=>p.country==='US'),[],selected)('','ASIN').costKnown,false);
 assert.equal(createCostReference([...products,{...products[1],cost:21}],[],selected)('','ASIN').costKnown,false);
});
test('manual zero is valid, invalid costs stay unknown and manual cost survives source replacement',()=>{
 for(const source of [products,[{...products[0],cost:999}],[]])assert.equal(createCostReference(source,[],[{asin:'ASIN',mode:'manual',manualCost:0}])('','ASIN').costKnown,true);
 for(const value of ['',null,-1,NaN])assert.equal(createCostReference(products,[],[{asin:'ASIN',mode:'manual',manualCost:value}])('','ASIN').costKnown,false);
});
test('selection is seller scoped and keeps frozen order costs while updating new lines',()=>{
 const order=(account,key)=>({account,asin:'ASIN',sku:'USSKU',ukey:key,'amazon-order-id':key,'purchase-date':'2026-11-01','order-status':'Shipped',quantity:1,'item-price':40});
 const d=logic.build({products:[...products,{account:'B',asin:'ASIN',sku:'USSKU',cost:50}],costPolicies:[{account:'A',asin:'ASIN',mode:'manual',manualCost:7}],orders:[order('A','old'),order('A','new'),order('B','other')],orderCosts:new Map([['old',12]])});
 assert.deepEqual(d.orders.map(r=>r.unitCost),[12,7,50]);assert.equal(d.orders[0].costFrozen,true);assert.equal(d.inventory.find(r=>r.account==='A').cost,7);
});
