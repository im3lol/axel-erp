const {test}=require('node:test'),assert=require('node:assert/strict');
const {expectedOrderFees}=require('../src/logic');
const {orderEconomics}=require('../src/order-economics');
const {unreimbursed}=require('../src/claims');
const sale=(id,orderId,sku,qty,price,date)=>({id,orderId,sku,qty,itemPrice:price,date,account:'Axel',salesIncluded:true});
test('orders Amazon has not posted yet carry the fees the same SKU had, or the fee share of sales',()=>{
 const orders=[sale(1,'A','S1',1,100,'2026-11-01'),sale(2,'B','S1',2,200,'2026-11-02'),sale(3,'C','S1',1,100,'2026-11-15'),sale(4,'D','S2',1,300,'2026-11-15'),{...sale(5,'E','S1',1,100,'2026-11-15'),salesIncluded:false}];
 const expenses=[{type:'Order',orderId:'A',sku:'S1',amount:30},{type:'Order',orderId:'B',sku:'S1',amount:60}];
 const out=expectedOrderFees([...orders,sale(6,'F','S1',1,100,'2026-10-01')],expenses,{through:'2026-11-14T10:00:00Z'});
 assert.deepEqual(expectedOrderFees(orders,expenses,null),[],'no Finances API coverage: nothing estimated');
 assert.deepEqual(out.map(e=>[e.orderId,e.amount]),[['C',30],['D',90]],'S1: 30 per unit; S2 has no history: 30% of its sale');
 assert.ok(out.every(e=>e.category==='Expected Amazon Fees'&&e.source==='estimate'));
});
test('an order without posted fees shows its expected net: sale − expected fees − cost',()=>{
 const e=orderEconomics({items:[{active:true,qty:1,itemPrice:500,totalCost:200}],paymentOpen:true,expectedFees:120});
 assert.equal(e.sale.net,380);assert.equal(e.finalNet,180);assert.equal(e.missing.length,0);assert.equal(e.sale.expected,true);
});
test('one list of everything Amazon has not reimbursed, with what to do',()=>{
 const d={inventory:[{account:'Axel',sku:'S1',cost:50,costKnown:true}],
  shipments:[{id:1,account:'Axel',date:'2026-10-01',po:'FBA1',sku:'S1',openMissing:2,unitCost:50,check:'MISSING',reimbursedQty:0}],
  warehouseClaims:[{id:'Axel:S1',account:'Axel',date:'2026-11-10',sku:'S1',openQty:1,unitCost:50,openValue:50,lostQty:1,damagedQty:0,foundQty:0,reimbursedQty:0,reimbursedAmount:0}],
  returns:[{id:7,claim:true,qty:1,reimbursedQty:0,account:'Axel',date:'2026-09-01',orderId:'O1',sku:'S1',unitCost:50},{id:8,claim:false,qty:1,account:'Axel'}],
  refunds:[{id:9,status:'No return received',counted:true,account:'Axel',date:'2026-09-01',orderId:'O2',sku:'S1',qty:1,amount:-100},{id:10,status:'No return received',counted:true,account:'Axel',date:'2026-09-01',orderId:'O3',sku:'S1',qty:1}],
  reimbursements:[{account:'Axel',orderId:'O3',sku:'S1'}]};
 const rows=unreimbursed(d,'2026-11-16');
 assert.deepEqual(rows.map(r=>[r.id,r.qty,r.value,r.status]).sort(),[['inbound:1',2,100,'افتح حالة'],['refund:9',1,50,'افتح حالة'],['return:7',1,50,'افتح حالة'],['warehouse:Axel:S1',1,50,'أمازون ممكن تعوّض تلقائي']].sort());
});
