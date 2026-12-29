const {test}=require('node:test');
const assert=require('node:assert/strict');
const logic=require('../src/logic');
const from='2026-11-01',to='2026-11-30';
const metric=(d,name,kind='dashboard')=>logic[kind](d,from,to).find(r=>r.metric===name).total;
const product={account:'Axel',sku:'SKU',asin:'ASIN',cost:20,costKnown:true};
const order={account:'Axel',sku:'SKU',asin:'ASIN',ukey:'order','amazon-order-id':'ORDER','purchase-date':from,'order-status':'Shipped',quantity:2,'item-price':100};
test('missing sales are unknown across profit and monthly reports; real zero and costs stay distinct',()=>{
 const d=logic.build({products:[product],orders:[{...order,'item-price':''}]});
 assert.equal(metric(d,'Gross Sales'),null);assert.equal(metric(d,'Orders Product Cost'),40);assert.equal(metric(d,'Net Profit'),null);
 assert.equal(logic.monthly(d,'total',to).soFar.net,null);
 const zero=logic.build({products:[product],orders:[{...order,'item-price':0}]});assert.equal(metric(zero,'Gross Sales'),0);assert.equal(metric(zero,'Net Profit'),-40);
});
test('monthly net sales: split per account, and the last complete month against the month before',()=>{
 const sale=(account,date,price)=>({account,sku:'SKU',asin:'ASIN',ukey:account+date,'amazon-order-id':account+date,'purchase-date':date,'order-status':'Shipped',quantity:1,'item-price':price});
 const orders=[];
 for(let day=1;day<=28;day++){const dd=String(day).padStart(2,'0');orders.push(sale('Axel','2026-10-'+dd,100),sale('Novena','2026-10-'+dd,50),sale('Axel','2026-11-'+dd,200));}
 orders.push(sale('Axel','2026-12-01',300));
 const m=logic.monthly(logic.build({products:[product,{...product,account:'Novena'}],orders}),'total','2026-12-05');
 assert.deepEqual(m.months.map(x=>[x.month,x.partial]),[['2026-10',false],['2026-11',false],['2026-12',true]]);
 assert.deepEqual(m.months[0].byAccount,{total:4200,Axel:2800,Novena:1400});
 assert.equal(m.lastFull.month,'2026-11');assert.equal(m.lastFull.net,5600);assert.equal(m.lastFull.prevMonth,'2026-10');assert.equal(m.lastFull.prevNet,4200);
 assert.equal(m.soFar.net,300);assert.equal(m.soFar.prevTo,'2026-11-05');assert.equal(m.soFar.prevNet,1000);assert.deepEqual(m.soFar.byAccount,{total:300,Axel:300,Novena:0});
});
test('only cash-reimbursed units contribute acquisition cost; inventory compensation is not expensed twice',()=>{
 const d=logic.build({products:[product],reimbursements:[{account:'Axel',sku:'SKU',ukey:'R','reimbursement-id':'R','approval-date':from,reason:'WarehouseLost','quantity-reimbursed-total':3,'quantity-reimbursed-cash':1,'quantity-reimbursed-inventory':2,'amount-total':30}]});
 assert.equal(d.reimbursements[0].qty,3);assert.equal(d.reimbursements[0].productCost,20);assert.equal(d.reimbursements[0].profit,10);assert.equal(metric(d,'Net Profit'),10);
});
test('missing return and shipment costs invalidate only their dependent metrics',()=>{
 const d=logic.build({orders:[{...order,sku:'UNKNOWN'}],returns:[{account:'Axel',sku:'UNKNOWN','order-id':'ORDER','return-date':from,quantity:1,'detailed-disposition':'SELLABLE'}],shipments:[{account:'Axel',sku:'UNKNOWN',date:from,shipped:1,received:1}]});
 assert.equal(metric(d,'Gross Sales'),100);assert.equal(metric(d,'Sellable Returned Cost'),null);assert.equal(metric(d,'Cost of Sellable Returns','goods'),null);assert.equal(metric(d,'Shipment Sent Cost'),null);assert.equal(metric(d,'Cost of Units Sent','goods'),null);
});
test('unknown-cost damaged returns stay visible instead of disappearing as zero loss',()=>{
 const d=logic.build({orders:[{...order,sku:'UNKNOWN'}],returns:[{account:'Axel',sku:'UNKNOWN','order-id':'ORDER','return-date':from,quantity:1,'detailed-disposition':'CUSTOMER_DAMAGED'}]});
 assert.equal(d.losses.length,1);assert.equal(metric(d,'Losses'),null);assert.equal(metric(d,'Loss Qty'),1);
});
test('invalid frozen values cannot become confirmed zero costs and seller accounts remain separate',()=>{
 const d=logic.build({orders:[{...order,sku:'UNKNOWN',ukey:'invalid'}],orderCosts:new Map([['invalid',NaN]])});assert.equal(d.orders[0].costFrozen,false);assert.equal(metric(d,'Orders Product Cost'),null);
 // The same SKU under another seller is a different listing: SKU alone never crosses sellers.
 const isolated=logic.build({products:[product],orders:[{...order,account:'Novena',asin:''}]});assert.equal(isolated.orders[0].productFound,false);
 // The same ASIN is the same product: its purchase cost is shared within the workspace when the seller has no row.
 const shared=logic.build({products:[product],orders:[{...order,account:'Novena'}]});assert.equal(shared.orders[0].productFound,true);assert.equal(shared.orders[0].unitCost,20);
});
