const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeTransaction,current}=require('../src/finances-api');
const {orderEconomics}=require('../src/order-economics');
const egp=v=>({currencyAmount:v,currencyCode:'EGP'});
const shipment=(over={})=>({transactionId:'T1',transactionType:'Shipment',transactionStatus:'DEFERRED',description:'Order Payment',postedDate:'2026-11-14T10:00:00Z',totalAmount:egp(790),
 marketplaceDetails:{marketplaceId:'ARBP9OOSHTCHU'},relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'O-1'}],
 breakdowns:[{breakdownType:'Sales',breakdownAmount:egp(1000),breakdowns:[{breakdownType:'Product Charges',breakdownAmount:egp(1000),breakdowns:[{breakdownType:'Principal',breakdownAmount:egp(1000)}]}]},
  {breakdownType:'Expenses',breakdownAmount:egp(-210),breakdowns:[{breakdownType:'AmazonFees',breakdownAmount:egp(-210),breakdowns:[{breakdownType:'Commission',breakdownAmount:egp(-150)},{breakdownType:'FBAPerUnitFulfillmentFee',breakdownAmount:egp(-60)}]}]}],
 items:[{contexts:[{contextType:'ProductContext',sku:'A',asin:'B0',quantityShipped:2}]}],...over});

test('a shipment transaction is flattened into value, labelled fees and a reconciled net',()=>{
 const r=normalizeTransaction(shipment(),'ARBP9OOSHTCHU');
 assert.equal(r.orderId,'O-1');assert.equal(r.status,'DEFERRED');assert.equal(r.charges,1000);assert.equal(r.feesTotal,-210);assert.equal(r.total,790);assert.equal(r.balanced,true);
 assert.deepEqual(r.fees,[{label:'عمولة البيع',amount:-150},{label:'رسوم FBA والشحن',amount:-60}]);
 assert.deepEqual(r.skus,[{sku:'A',asin:'B0',qty:2}]);
});

test('breakdowns that do not reconcile are flagged; other marketplaces are skipped; bad input fails',()=>{
 assert.equal(normalizeTransaction(shipment({totalAmount:egp(800)})).balanced,false);
 assert.equal(normalizeTransaction(shipment({marketplaceDetails:{marketplaceId:'OTHER'}}),'ARBP9OOSHTCHU'),null);
 assert.throws(()=>normalizeTransaction(shipment({totalAmount:{}})));
 assert.throws(()=>normalizeTransaction(shipment({transactionId:''})));
});

test('account-level money: ads and storage are expenses, inventory reimbursements income, payouts apart',()=>{
 const {accountExpenses}=require('../src/finances-api');
 const make=(id,type,description,total,posted='2026-11-02T00:00:00Z')=>normalizeTransaction({transactionId:id,transactionType:type,transactionStatus:'RELEASED',description,postedDate:posted,totalAmount:egp(total),breakdowns:[]});
 const e=accountExpenses([make('a','ProductAdsPayment','ProductAdsPayment',-500),make('b','ServiceFee','FBAStorageBilling',-80),make('c','ServiceFee','FBALongTermStorageBilling',-20,'2026-10-02T00:00:00Z'),make('d','FBAInventoryReimbursement','WAREHOUSE_LOST_MANUAL',300),make('e','Transfer','Disbursement',9000),normalizeTransaction(shipment())]);
 assert.deepEqual(e.categories.map(c=>[c.label,c.total]),[['الإعلانات',-500],['التخزين الشهري',-80],['التخزين طويل المدى',-20],['تعويضات المخزون',300],['تحويلات للبنك',9000]]);
 assert.deepEqual(e.totals,{expenses:-600,income:300,adjustments:0,payouts:9000});
 assert.deepEqual(e.months.map(m=>m.month),['2026-10','2026-11']);
});

test('a release replaces the deferred transaction it points to',()=>{
 const a=normalizeTransaction(shipment()),b=normalizeTransaction(shipment({transactionId:'T2',transactionStatus:'RELEASED',relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'O-1'},{relatedIdentifierName:'DEFERRED_TRANSACTION_ID',relatedIdentifierValue:'T1'}]}));
 assert.deepEqual(current([a,b]).map(r=>r.transactionId),['T2']);
});

test('order economics uses Finances API until the settlement arrives, then the settlement wins',()=>{
 const item={active:true,qty:2,itemPrice:1000,totalCost:400};
 const live=[normalizeTransaction(shipment())];
 const e=orderEconomics({items:[item],finances:live});
 assert.equal(e.sale.provisional,true);assert.equal(e.sale.net,790);assert.equal(e.finalNet,390);assert.equal(e.complete,true);
 assert.match(e.notes[0],/مؤجّل/);
 const covered=[normalizeTransaction(shipment({relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'O-1'},{relatedIdentifierName:'SETTLEMENT_ID',relatedIdentifierValue:'S1'}]}))];
 const line={source:'settlement','settlement id':'S1',type:'Order',sku:'A','product sales':'1000','selling fees':'-150','fba fees':'-55',total:'795'};
 const settled=orderEconomics({items:[item],finances:covered,transactions:[line]});
 assert.equal(settled.sale.settled,true);assert.equal(settled.sale.net,795);assert.equal(settled.sale.partial,undefined);
 // Real case: the second shipment of a settled order is in a settlement not imported yet.
 const later=normalizeTransaction(shipment({transactionId:'T9',totalAmount:egp(1580),breakdowns:[{breakdownType:'Sales',breakdownAmount:egp(2000)},{breakdownType:'Expenses',breakdownAmount:egp(-420),breakdowns:[{breakdownType:'Commission',breakdownAmount:egp(-420)}]}],relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'O-1'},{relatedIdentifierName:'SETTLEMENT_ID',relatedIdentifierValue:'S2'}]}));
 const split=orderEconomics({items:[item],finances:[...covered,later],transactions:[line]});
 assert.equal(split.sale.partial,true);assert.equal(split.sale.value,3000);assert.equal(split.sale.net,2375);assert.equal(split.sale.feesTotal,-625);
 const refund=normalizeTransaction(shipment({transactionId:'R1',transactionType:'Refund',description:'Refund Order',totalAmount:egp(-410),breakdowns:[{breakdownType:'Sales',breakdownAmount:egp(-500)},{breakdownType:'Expenses',breakdownAmount:egp(90),breakdowns:[{breakdownType:'Commission',breakdownAmount:egp(120)},{breakdownType:'RefundCommission',breakdownAmount:egp(-30)}]}]}));
 const withRefund=orderEconomics({items:[item],finances:[...live,refund],returns:[{qty:1,sellable:true,unitCost:200}]});
 assert.equal(withRefund.refund.provisional,true);assert.equal(withRefund.refund.refunded,-500);assert.equal(withRefund.refund.net,-410);assert.equal(withRefund.refund.estimated,false);
 assert.equal(withRefund.finalNet,180);
});

test('ShippingHB (Easy Ship holdback) is an FBA fee, as the settlement files it; commission stays a selling fee',()=>{
 const {toTransactionRows}=require('../src/finances-api');
 const tx=shipment({totalAmount:egp(846.5),breakdowns:[{breakdownType:'Sales',breakdownAmount:egp(1000),breakdowns:[{breakdownType:'Principal',breakdownAmount:egp(1000)}]},
  {breakdownType:'Expenses',breakdownAmount:egp(-153.5),breakdowns:[{breakdownType:'AmazonFees',breakdownAmount:egp(-153.5),breakdowns:[{breakdownType:'Commission',breakdownAmount:egp(-150)},{breakdownType:'ShippingHB',breakdownAmount:egp(-3.5),breakdowns:[{breakdownType:'Base',breakdownAmount:egp(-3.07)},{breakdownType:'Tax',breakdownAmount:egp(-0.43)}]}]}]}]});
 const [row]=toTransactionRows(tx);
 assert.equal(Number(row['selling fees']),-150);assert.equal(Number(row['fba fees']),-3.5);assert.equal(Number(row.total),846.5);
});
