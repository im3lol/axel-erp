const {test}=require('node:test');const assert=require('node:assert/strict');
const logic=require('../src/logic');const {financialIssues}=require('../src/lifecycle');
const date='2026-11-05';
const p={account:'Axel',sku:'OLD',asin:'ASIN',fnsku:'FN',cost:20,costKnown:true};
const order={account:'Axel',id:1,sku:'OLD',asin:'ASIN','amazon-order-id':'O','purchase-date':date,'order-status':'Shipped',quantity:2,'item-price':100};
const ret={account:'Axel',id:2,ukey:'RET',sku:'NEW',asin:'ASIN','order-id':'O','return-date':date,quantity:2,'detailed-disposition':'CARRIER_DAMAGED'};
const reimb={account:'Axel',id:3,sku:'NEW',asin:'ASIN','amazon-order-id':'O','approval-date':date,'reimbursement-id':'R',reason:'CustomerReturn','amount-total':60,'quantity-reimbursed-total':2,'quantity-reimbursed-cash':2,'quantity-reimbursed-inventory':0};
const build=x=>logic.build({products:[p],orders:[order],returns:[ret],reimbursements:[reimb],...x});
test('changed SKU links by seller, order and ASIN, preserves original unit cost',()=>{
 const d=build({orders:[{...order,ukey:'frozen'}],orderCosts:new Map([['frozen',15]])});
 assert.equal(d.returns[0].unitCost,15);assert.equal(d.returns[0].unitSale,50);assert.equal(d.returns[0].reimbursement,60);assert.equal(d.returns[0].claimStatus,'Reimbursed');
});
test('same ASIN on another order or seller never closes a claim',()=>{
 for(const override of [{'amazon-order-id':'OTHER'},{account:'Novena'}]){const d=build({reimbursements:[{...reimb,...override}]});assert.equal(d.returns[0].claimReimbursed,0);assert.equal(d.returns[0].claimStatus,'Need Claim');}
});
test('multiple return events do not duplicate one reimbursement amount',()=>{
 const d=build({returns:[{...ret,quantity:1},{...ret,id:4,ukey:'OTHER',quantity:1}]});
 assert.equal(d.returns.reduce((n,r)=>n+r.reimbursement,0),0);assert.ok(d.returns.every(r=>r.linkReview&&r.claimStatus==='Needs Review'));assert.equal(d.reimbursements[0].returnLinkStatus,'تحتاج مراجعة الإسناد');
});
test('partial unit compensation leaves the remaining units visible as loss',()=>{
 const d=build({reimbursements:[{...reimb,'quantity-reimbursed-total':1,'quantity-reimbursed-cash':1,'amount-total':30}]});
 assert.equal(d.returns[0].claimStatus,'Partial Reimbursement');assert.equal(d.returns[0].reimbursedQty,1);assert.equal(d.returns[0].loss,20);assert.equal(d.losses.length,1);assert.equal(d.losses[0].qty,1);
});
test('inventory compensation is linked by quantity without inventing cash income',()=>{
 const d=build({reimbursements:[{...reimb,'quantity-reimbursed-cash':0,'quantity-reimbursed-inventory':2,'amount-total':0}]});
 assert.equal(d.returns[0].claimStatus,'Reimbursed');assert.equal(d.returns[0].reimbursement,0);assert.equal(d.reimbursements[0].productCost,0);assert.ok(financialIssues(d,date,date).some(r=>r.reason.includes('تعويض مخزني')));
});
test('reversal links only to original reimbursement for the same product',()=>{
 const reversal={...reimb,id:4,'reimbursement-id':'REV','original-reimbursement-id':'R','amazon-order-id':'',reason:'Reversal','quantity-reimbursed-total':-2,'quantity-reimbursed-cash':-2,'amount-total':-60};
 const d=build({reimbursements:[reimb,reversal]});assert.equal(d.returns[0].claimReimbursed,0);assert.equal(d.returns[0].claimStatus,'Need Claim');assert.equal(d.reimbursements[1].orderId,'O');
 const other=build({reimbursements:[reimb,{...reversal,asin:'OTHER'}]});assert.equal(other.reimbursements[1].orderId,'');
});
test('unknown amounts, oversized units and unrelated reasons never assert full compensation',()=>{
 for(const extra of [{'amount-total':''},{'quantity-reimbursed-total':3},{reason:'WarehouseLost'}]){const d=build({reimbursements:[{...reimb,...extra}]});assert.equal(d.returns[0].claimStatus,'Needs Review');assert.equal(d.returns[0].reimbursement,0);}
});
test('refund transaction with changed SKU replaces estimated return deduction once',()=>{
 const d=build({transactions:[{account:'Axel',sku:'OLD',type:'Refund','order id':'O','date/time':date,'product sales':-80,quantity:2}]});
 assert.equal(d.refunds.length,1);assert.equal(d.deductions[0].amount,80);assert.equal(d.deductions[0].source,'Refund transaction');
});
test('sale price of several same-ASIN order lines is weighted, not first-line only',()=>{
 const d=build({orders:[{...order,quantity:1,'item-price':40},{...order,id:5,sku:'OTHER',quantity:1,'item-price':60}]});
 assert.equal(d.returns[0].salesDeduction,100);
});
test('removals resolve product and exact movement but do not duplicate fees as expenses',()=>{
 const removal={account:'Axel',id:8,sku:'OLD',fnsku:'FN','request-date':date,'order-id':'REMOVE','order-type':'Return','shipped-quantity':1,'removal-fee':5};
 const movement={account:'Axel',id:9,msku:'OLD',fnsku:'FN',asin:'ASIN','event type':'VendorReturns','reference id':'REMOVE',quantity:-1};
 const d=build({returns:[],reimbursements:[],removals:[removal],ledger:[movement,{...movement,id:10,'reference id':'OTHER',quantity:-5},{...movement,account:'Novena',id:11}]});
 assert.equal(d.removals[0].account,'Axel');assert.equal(d.removals[0].asin,'ASIN');assert.equal(d.removals[0].shippedValue,20);assert.equal(d.removals[0].ledgerQty,1);assert.equal(d.removals[0].ledgerStatus,'مطابق لحركة المخزون');assert.equal(d.expenses.length,0);
});
test('a disposal with a known cost is a loss; an unknown cost and unconfirmed refunds block certified profit',()=>{
 const d=build({returns:[],reimbursements:[],removals:[{account:'Axel',id:8,sku:'OLD','request-date':date,'order-id':'D','disposed-quantity':1}]});
 const metric=(x,name)=>logic.dashboard(x,date,date).find(r=>r.metric===name).total;
 assert.equal(metric(d,'Disposal Losses'),20);assert.equal(metric(d,'Net Profit'),40);assert.ok(!financialIssues(d,date,date).some(r=>r.source==='removals'));
 const unknown=build({returns:[],reimbursements:[],removals:[{account:'Axel',id:9,sku:'NOCOST','request-date':date,'order-id':'D2','disposed-quantity':1}]});
 assert.equal(metric(unknown,'Net Profit'),null);assert.ok(financialIssues(unknown,date,date).some(r=>r.source==='removals'));
 const estimate=build({reimbursements:[]});assert.ok(financialIssues(estimate,date,date).some(r=>r.source==='refunds'));
});
test('returns exceeding original order quantity are exposed, not certified as profit',()=>{
 const d=build({returns:[{...ret,quantity:3,'detailed-disposition':'SELLABLE'}],reimbursements:[]});
 assert.ok(financialIssues(d,date,date).some(r=>r.reason.includes('تتجاوز')));assert.equal(logic.dashboard(d,date,date).find(r=>r.metric==='Net Profit').total,null);
});
test('warehouse reimbursement reversal reverses the original frozen cost once',()=>{
 const original={...reimb,ukey:'warehouse',reason:'WarehouseLost','amazon-order-id':''};
 const reversed={...reimb,id:4,ukey:'reversal','reimbursement-id':'REV','original-reimbursement-id':'R','amazon-order-id':'',reason:'Reversal','amount-total':-60,'quantity-reimbursed-total':-2,'quantity-reimbursed-cash':-2};
 const d=build({orders:[],returns:[],reimbursements:[original,reversed],orderCosts:new Map([['reimb|warehouse',15]])});
 assert.equal(d.reimbursements[0].productCost,30);assert.equal(d.reimbursements[1].productCost,-30);assert.equal(logic.dashboard(d,date,date).find(r=>r.metric==='Net Profit').total,0);
});
