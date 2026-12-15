const {test}=require('node:test');
const assert=require('node:assert/strict');
const {allocateInbound,warehouseClaims,claimsSummary}=require('../src/claims');
test('Lost_Inbound reimbursements are allocated to missing shipment lines oldest first',()=>{
 const shipments=[{sku:'A',date:'2026-01-01',shipped:10,received:8,transit:0,missing:2,check:'MISSING',unitCost:50},{sku:'A',date:'2026-02-01',shipped:5,received:2,transit:0,missing:3,check:'MISSING',unitCost:50},{sku:'B',date:'2026-02-01',shipped:4,received:1,transit:3,missing:0,check:'Receiving',unitCost:10}];
 allocateInbound(shipments,[{sku:'A',reason:'Lost_Inbound',qty:3,amount:120,date:'2026-03-01',reimbursementId:'R1'},{sku:'A',reason:'CustomerReturn',qty:9,amount:999}]);
 assert.deepEqual(shipments.map(s=>[s.deliveryState,s.reimbursedQty,s.openMissing,s.claimStatus]),[['ناقص بعد قفل الشحنة',2,0,'تم التعويض'],['ناقص بعد قفل الشحنة',1,2,'تعويض جزئي'],['تحت الاستلام',0,0,'']]);
 assert.equal(shipments[0].reimbursedAmount,80);assert.equal(shipments[1].openMissingValue,100);
});
test('warehouse: lost net of found plus damaged, against Lost/Damaged_Warehouse paid',()=>{
 const ledger=[{event:'Adjustments',reason:'M',qty:-3,sku:'A',account:'X',date:'2026-05-01'},{event:'Adjustments',reason:'F',qty:1,sku:'A',account:'X',date:'2026-05-03'},{event:'Adjustments',reason:'E',qty:-1,sku:'A',account:'X',date:'2026-05-02'},{event:'Adjustments',reason:'Q',qty:-5,sku:'A',account:'X'},{event:'Adjustments',reason:'M',qty:-1,sku:'B',account:'X',date:'2026-05-01'}];
 const rows=warehouseClaims(ledger,[{sku:'A',reason:'Lost_Warehouse',qty:1,amount:90,reimbursementId:'W1',account:'X',date:'2026-06-01'},{sku:'C',reason:'Damaged_Warehouse',qty:1,amount:40,account:'X'}],[{sku:'A',cost:100},{sku:'B',cost:20,costKnown:false}]);
 const a=rows.find(r=>r.sku==='A');assert.deepEqual([a.lostQty,a.damagedQty,a.owedQty,a.reimbursedQty,a.openQty,a.openValue,a.status],[2,1,3,1,2,200,'تعويض جزئي']);
 assert.equal(rows.find(r=>r.sku==='B').openValue,null);assert.equal(rows.find(r=>r.sku==='C').status,'تعويض بدون فقد مسجّل');
 const s=claimsSummary({returns:[{qty:1,sellable:false,claim:true,claimStatus:'Reimbursed',reimbursedQty:1,reimbursement:50,loss:0,unitCost:40},{qty:2,sellable:false,claim:true,claimStatus:'Need Claim',reimbursedQty:0,loss:80,unitCost:40},{qty:3,sellable:false,claim:false,loss:120},{qty:4,sellable:true}],shipments:[],warehouseClaims:rows,refunds:[]});
 // Claimable (warehouse/carrier damage) apart from the seller's own loss (customer damage, defects).
 assert.deepEqual([s.returns.unsellable,s.returns.claimable,s.returns.reimbursed,s.returns.notReimbursed,s.returns.openLoss,s.returns.ownLossUnits,s.returns.ownLoss],[6,3,1,2,80,3,120]);
 assert.deepEqual([s.warehouse.open,s.warehouse.openValue,s.warehouse.openValueUnknown],[3,200,1]);
});
test('surplus received on another shipment of the same SKU settles missing units before reimbursements',()=>{
 const shipments=[{sku:'A',date:'2026-01-01',shipped:10,received:7,missing:3,check:'MISSING',unitCost:5},{sku:'A',date:'2026-01-05',shipped:4,received:6,missing:0,check:'Received more'}];
 allocateInbound(shipments,[{sku:'A',reason:'Lost_Inbound',qty:1,amount:9}]);
 assert.deepEqual([shipments[0].receivedElsewhere,shipments[0].reimbursedQty,shipments[0].openMissing,shipments[0].claimStatus],[2,1,0,'تم التعويض']);
});
