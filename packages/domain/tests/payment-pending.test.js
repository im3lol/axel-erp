const {test}=require('node:test'),assert=require('node:assert/strict');
const {orderEconomics}=require('../src/order-economics');
const {financialIssues}=require('../src/lifecycle');
test('a return in the open financial cycle is a refund on its way, an older one is a missing refund',()=>{
 const d={returns:[],refunds:[{id:1,date:'2026-11-15',account:'Novena',sku:'S',source:'Returns report'},{id:2,date:'2026-11-02',account:'Novena',sku:'S',source:'Returns report'}]};
 Object.defineProperty(d,'financeCoverage',{value:{Novena:{from:'2026-05-01T00:00:00Z',through:'2026-11-14T11:00:00Z'}},enumerable:false});
 assert.deepEqual(financialIssues(d,'2026-11-01','2026-11-16').map(i=>i.id),[2]);
 const e=orderEconomics({items:[{active:true,qty:1,itemPrice:100,totalCost:40}],transactions:[{type:'Order','product sales':100,total:70}],returns:[{qty:1,salesDeduction:100}],refundOpen:true});
 assert.equal(e.missing.length,0);assert.equal(e.paymentPending,true);
});
test('an order in the open financial cycle shows payments on their way, not missing data',()=>{
 const items=[{active:true,qty:1,itemPrice:500,totalCost:200}];
 const open=orderEconomics({items,paymentOpen:true});
 assert.equal(open.paymentPending,true);assert.equal(open.missing.length,0);assert.equal(open.pending.length,1);assert.equal(open.complete,false);
 const old=orderEconomics({items});
 assert.equal(old.paymentPending,false);assert.equal(old.missing.length,1,'an old order without any payment is missing data');
 const cancelled=orderEconomics({items:[{active:false,qty:1,itemPrice:500,totalCost:200}],paymentOpen:true});
 assert.equal(cancelled.paymentPending,false,'nothing is due for an order with no sold units');
});
