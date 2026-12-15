const{test}=require('node:test');const assert=require('node:assert/strict');
const logic=require('@axel/domain');const{contributions,plans}=require('../src/modules/reports/breakdown');
const from='2026-11-01',to='2026-11-11';
function fixture(){const common={account:'Axel',date:from,costKnown:true,productFound:true};return{
 orders:[{...common,id:1,qty:2,itemPrice:100,totalCost:20},{...common,id:2,qty:1,itemPrice:200,totalCost:30},{...common,id:3,qty:1,itemPrice:999,totalCost:99,cancelled:true}],
 deductions:[{...common,id:4,amount:12}],reimbursements:[{...common,id:5,amount:20,productCost:10,impact:true}],returns:[{...common,id:6,qty:1,returnedCost:10,sellable:true}],losses:[{...common,id:7,qty:1,loss:7}],
 expenses:['Selling Fees','FBA Fees','Other Transaction Fees','FBA Inventory Fee','Shipping Services','Removal / Return Fee','Other Fees','Amazon Fees','Ads','Storage Fees','Subscription','Manual'].map((category,i)=>({...common,id:10+i,amount:i+1,category})),
 inventory:[{...common,id:30,stock:5,cost:2,stockValue:10,price:7,amzUnfulfillable:1,amzInbound:3}],shipments:[{...common,id:31,shipped:5,received:3,missing:2,lossValue:4,unitCost:2,total:10}],ledger:['Receipts','Shipments','CustomerReturns','Adjustments','Adjustments','VendorReturns'].map((event,i)=>({...common,id:40+i,event,qty:i===3?-2:2})),};}
test('every dashboard and goods breakdown reconciles to the existing formula including all fee categories',()=>{
 const d=fixture();for(const report of [logic.dashboard(d,from,to),logic.goods(d,from,to)])for(const metric of report){assert.ok(plans[metric.metric],metric.metric);const rows=contributions(d,plans[metric.metric],from,to);assert.ok(rows.every(r=>r.contribution!==null),metric.metric);assert.ok(Math.abs(rows.reduce((s,r)=>s+r.contribution,0)-metric.total)<1e-8,metric.metric);}
});
test('current stock ignores the selected period; missing cost never turns into a zero contribution',()=>{
 const d=fixture();d.inventory[0].date='2000-01-01';d.inventory[0].costKnown=false;const rows=contributions(d,plans['Stock Cost Value'],from,to);assert.equal(rows.length,1);assert.equal(rows[0].contribution,null);assert.equal(rows[0].date,null);
 d.inventory[0].stock=0;assert.equal(contributions(d,plans['Stock Cost Value'],from,to)[0].contribution,0);
 d.orders[0].productFound=false;assert.equal(contributions(d,plans['Orders Product Cost'],from,to)[0].contribution,null);
 d.orders[0].costFrozen=true;assert.equal(contributions(d,plans['Orders Product Cost'],from,to)[0].contribution,20);
});
