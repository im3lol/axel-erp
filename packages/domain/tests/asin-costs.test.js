const{test}=require('node:test');const assert=require('node:assert/strict');const logic=require('../src/logic');
const order=(account,sku,asin,ukey=sku)=>({account,sku,asin,ukey,'amazon-order-id':ukey,'purchase-date':'2026-11-01','order-status':'Shipped',quantity:2,'item-price':100});
test('all report aliases and internal SKU identify an ASIN without supplying acquisition cost',()=>{
 const products=[{account:'Axel',sku:'MASTER',sku_sahal:'INTERNAL',fnsku:'FN',asin:'A',cost:12}];
 const d=logic.build({products,orders:[order('Axel','HISTORIC',''),order('Axel','INTERNAL',''),{...order('Axel','',''),fnsku:'FN'}],ledger:[{account:'Axel',msku:'HISTORIC',asin:'A',fnsku:'FN',quantity:1,'event type':'Receipts'}]});
 assert.ok(d.orders.every(r=>r.unitCost===12&&r.productFound&&r.asin==='A'));assert.match(d.orders[2].identifierBasis,/FNSKU/);
});
test('conflicting fallback identifiers stay unresolved; FNSKU can disambiguate a reused SKU',()=>{
 const {createCostReference}=require('../src/cost-reference'),resolve=createCostReference([{sku:'S',fnsku:'FA',asin:'A',cost:10},{sku:'S',fnsku:'FB',asin:'B',cost:20},{sku:'OTHER',fnsku:'FC',asin:'C',cost:30}]);
 assert.equal(resolve('S','').costKnown,false);assert.equal(resolve('S','','FB').cost,20);assert.equal(resolve('OTHER','','FA').costKnown,false);assert.match(resolve('OTHER','','FA').costReason,/متعارضة/);assert.equal(resolve('S','A','FB').cost,10,'explicit ASIN remains authoritative for reused historical aliases');
});
test('ASIN cost survives changed SKUs across orders, inventory, shipments and reimbursements without crossing sellers',()=>{
 const d=logic.build({products:[{account:'Axel',sku:'OLD',asin:'SAME-ASIN',cost:12,costKnown:true},{account:'Novena',sku:'OLD',asin:'SAME-ASIN',cost:30,costKnown:true}],orders:[order('Axel','NEW','SAME-ASIN'),order('Novena','OTHER','SAME-ASIN')],fbastock:[{account:'Axel',sku:'NEW',asin:'SAME-ASIN',fulfillable:3}],shipments:[{account:'Axel',sku:'NEW',asin:'SAME-ASIN',shipped:2,received:1,date:'2026-11-01'}],reimbursements:[{account:'Axel',sku:'NEW',asin:'SAME-ASIN','approval-date':'2026-11-01','reimbursement-id':'R','amount-total':20,'quantity-reimbursed-cash':1}]});
 assert.deepEqual(d.orders.map(r=>r.unitCost),[12,30]);assert.ok(d.orders.every(r=>r.productFound));assert.equal(d.inventory.find(r=>r.sku==='NEW').stockValue,36);assert.equal(d.shipments[0].unitCost,12);assert.equal(d.reimbursements[0].cost,12);
});
test('conflicting costs for one ASIN are unknown while identical costs and historical frozen values stay valid',()=>{
 const products=[{account:'Axel',sku:'A',asin:'ASIN',cost:10},{account:'Axel',sku:'B',asin:'ASIN',cost:20}];
 const d=logic.build({products,orders:[order('Axel','A','ASIN'),order('Axel','C','ASIN','frozen')],orderCosts:new Map([['frozen',15]])});
 assert.equal(d.orders[0].productFound,false);assert.match(d.orders[0].costReason,/مختلفة/);assert.equal(d.orders[1].unitCost,15);assert.equal(d.orders[1].costFrozen,true);
 products[1].cost=10;const same=logic.build({products,orders:[order('Axel','NEW','ASIN')]});assert.equal(same.orders[0].unitCost,10);assert.equal(same.orders[0].productFound,true);
});
test('ASIN takes priority over a reused SKU and absent ASIN never borrows another product cost',()=>{
 const products=[{account:'Axel',sku:'REUSED',asin:'OLD-ASIN',cost:10},{account:'Axel',sku:'OTHER',asin:'NEW-ASIN',cost:50}];
 const d=logic.build({products,orders:[order('Axel','REUSED','NEW-ASIN'),order('Axel','UNMAPPED','')],fbastock:[{account:'Axel',sku:'REUSED',asin:'NEW-ASIN',fulfillable:1}]});assert.equal(d.orders[0].unitCost,50);assert.equal(d.inventory.find(r=>r.sku==='REUSED').cost,50);assert.equal(d.orders[1].productFound,false);assert.match(d.orders[1].costReason,/ASIN غير متاح/);
});
