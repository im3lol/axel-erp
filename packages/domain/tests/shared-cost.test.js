const {test}=require('node:test'),assert=require('node:assert/strict');
const {createCostReference}=require('../src/cost-reference');
const logic=require('../src/logic');
test('an ASIN listed in the sheet under the other seller takes that row\'s cost; own rows always win',()=>{
 const novena=[{account:'Novena',sku:'U9-F1JO-9P29',asin:'B07C8H1Z1S',cost:659.48,costKnown:true}];
 const resolve=createCostReference([],[],[],novena);
 const r=resolve('1N-ZYU8-PNHI','B07C8H1Z1S');
 assert.equal(r.costKnown,true);assert.equal(r.cost,659.48);assert.equal(r.costBorrowedFrom,'Novena');assert.match(r.costBasis,/Novena/);
 const own=createCostReference([{account:'Axel',sku:'X',asin:'B07C8H1Z1S',cost:700,costKnown:true}],[],[],novena)('X','B07C8H1Z1S');
 assert.equal(own.cost,700);assert.equal(own.costBorrowedFrom,'');
 const conflicting=createCostReference([],[],[],[...novena,{account:'Novena',asin:'B07C8H1Z1S',cost:800,costKnown:true}])('','B07C8H1Z1S');
 assert.equal(conflicting.costKnown,false,'two different costs elsewhere stay unresolved');
});
test('stock of a seller is valued with the cost listed under the other seller of the workspace',()=>{
 const d=logic.build({products:[{account:'Novena',sku:'U9-F1JO-9P29',asin:'B07C8H1Z1S',cost:659.48,costKnown:true}],
  fbastock:[{account:'Axel',sku:'1N-ZYU8-PNHI',asin:'B07C8H1Z1S','afn-fulfillable-quantity':1,'afn-total-quantity':1}]},'2026-11-16');
 const item=d.inventory.find(i=>i.account==='Axel'&&i.sku==='1N-ZYU8-PNHI');
 assert.ok(item,'Amazon stock row exists');assert.equal(item.costKnown,true);assert.equal(item.cost,659.48);
});
