const {test}=require('node:test');
const assert=require('node:assert/strict');
const {classifyDisposals}=require('../src/lifecycle');
const {toTransactionRows,unsettledRows}=require('../src/finances-api');
const logic=require('../src/logic');
const egp=v=>({currencyCode:'EGP',currencyAmount:v});
const leaf=(type,v)=>({breakdownType:type,breakdownAmount:egp(v),breakdowns:[]});
const node=(type,children)=>({breakdownType:type,breakdownAmount:egp(children.reduce((n,c)=>n+c.breakdownAmount.currencyAmount,0)),breakdowns:children});

test('a disposed unit already counted as a return loss is not charged twice; the rest is a disposal loss',()=>{
 const returns=[{id:1,sku:'A',date:'2026-04-01',sellable:false,qty:2,reimbursedQty:0,loss:200},{id:2,sku:'A',date:'2026-09-01',sellable:false,qty:1,reimbursedQty:0,loss:100},{id:3,sku:'B',date:'2026-01-01',sellable:false,qty:1,reimbursedQty:1,loss:0}];
 const removals=[{id:10,sku:'A',date:'2026-05-01',disposed:3,unitCost:100,costKnown:true,account:'X'},{id:11,sku:'B',date:'2026-05-01',disposed:1,unitCost:50,costKnown:true,account:'X'},{id:12,sku:'C',date:'2026-05-01',disposed:1,unitCost:null,costKnown:false,account:'X'}];
 const losses=classifyDisposals(removals,returns);
 // A: 2 units covered by the April return (the September return is later than the disposal); 1 unit is a new loss.
 assert.deepEqual(losses.map(l=>[l.sku,l.qty,l.loss,l.coveredQty]),[['A',1,100,2],['B',1,50,0],['C',1,null,0]]);
 assert.match(removals[0].costReview,/2 وحدة مغطاة/);assert.equal(removals[2].costReview,'إعدام بتكلفة غير معروفة');
});

test('Finances API items become transaction rows with the settlement columns',()=>{
 const tx={transactionId:'R1',transactionType:'Refund',transactionStatus:'RELEASED',description:'Refund',postedDate:'2026-11-14T00:00:00Z',totalAmount:egp(-1093.25),
  relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'O-1'},{relatedIdentifierName:'SETTLEMENT_ID',relatedIdentifierValue:'S9'}],breakdowns:[],
  items:[{contexts:[{sku:'SKU1',asin:'B01',quantityShipped:1}],totalAmount:egp(-1093.25),breakdowns:[node('PromoRebates',[leaf('ShippingDiscount',5.83)]),node('ProductCharges',[leaf('OurPricePrincipal',-1250)]),node('Shipping',[leaf('ShippingPrincipal',-5.83)]),node('AmazonFees',[node('Commission',[leaf('Base',137.5),leaf('Tax',19.25)])])]}]};
 const [row]=toTransactionRows(tx);
 assert.deepEqual([row.type,row['order id'],row.sku,row['product sales'],row['shipping credits'],row['promotional rebates'],row['selling fees'],row.total,row.source,row['settlement id']],['Refund','O-1','SKU1','-1250','-5.83','5.83','156.75','-1093.25','finances','S9']);
 assert.deepEqual(unsettledRows([tx],new Set(['S9'])),[],'an imported settlement wins');
 // Real case: a deferred refund names the settlement it was deferred in, which does not contain the money.
 assert.equal(unsettledRows([{...tx,transactionStatus:'DEFERRED'}],new Set(['S9'])).length,1);
 const ads=toTransactionRows({transactionId:'A1',transactionType:'ProductAdsPayment',transactionStatus:'RELEASED',description:'ProductAdsPayment',postedDate:'2026-11-03T00:00:00Z',totalAmount:egp(-500),breakdowns:[]})[0];
 const storage=toTransactionRows({transactionId:'S1',transactionType:'ServiceFee',transactionStatus:'RELEASED',description:'FBAStorageBilling',postedDate:'2026-11-03T00:00:00Z',totalAmount:egp(-80),breakdowns:[]})[0];
 assert.deepEqual([ads.description,storage.type,storage.description,storage['fba fees']],['Cost of Advertising','FBA Transaction fees','FBA Inventory Storage Fee','-80'],'named and placed as in Amazon\'s payments report');
 const taxed=toTransactionRows({transactionId:'A2',transactionType:'ProductAdsPayment',transactionStatus:'RELEASED',description:'ProductAdsPayment',postedDate:'2026-11-02T07:24:38Z',totalAmount:egp(-7792.94),breakdowns:[],
  items:[{breakdowns:[{breakdownType:'Base',breakdownAmount:egp(-6835.91),breakdowns:null},{breakdownType:'Tax',breakdownAmount:egp(-957.03),breakdowns:null}],totalAmount:egp(-7792.94)}]})[0];
 assert.deepEqual([taxed['other transaction fees'],taxed.other,taxed.total],['-6835.91','-957.03','-7792.94'],'ad VAT under "other", as Amazon shows it');
});

test('dashboard: Finances refund replaces the estimated return deduction; ads and storage are classified; disposal loss lowers profit',()=>{
 const base={products:[{account:'Axel',sku:'S',asin:'A',cost:100,price:1000}],
  orders:[{account:'Axel',sku:'S',asin:'A','amazon-order-id':'O1','purchase-date':'2026-11-02','order-status':'Shipped','item-status':'Shipped','fulfillment-channel':'Amazon','sales-channel':'Amazon.eg',quantity:1,'item-price':1000}],
  returns:[{account:'Axel',sku:'S',asin:'A','order-id':'O1','return-date':'2026-11-05',quantity:1,'detailed-disposition':'SELLABLE'}],
  removals:[{account:'Axel',sku:'S','order-id':'RM','request-date':'2026-11-06','order-type':'Disposal','order-status':'Completed',disposition:'Unsellable','requested-quantity':1,'disposed-quantity':1,'shipped-quantity':0}],
  transactions:[],shipments:[],reimbursements:[],manual:[],fbastock:[],listing:[],ledger:[]};
 const metric=(d,name)=>logic.dashboard(d,'2026-11-01','2026-11-15').find(r=>r.metric===name).total;
 const before=logic.build(base,'2026-11-15');
 assert.equal(before.refunds[0].source,'Returns report');
 const refund={account:'Axel',source:'finances',type:'Refund','order id':'O1',sku:'S','date/time':'2026-11-07T00:00:00Z','product sales':'-1000','selling fees':'120',total:'-880','transaction status':'Released'};
 const ad={account:'Axel',source:'finances',type:'Service Fee',description:'Cost of Advertising','order id':'',sku:'','date/time':'2026-11-08T00:00:00Z','other transaction fees':'-300',total:'-300','transaction status':'Released'};
 const after=logic.build({...base,transactions:[refund,ad]},'2026-11-15');
 assert.equal(after.refunds.find(r=>r.orderId==='O1').source,'Refund transaction');
 assert.equal(metric(after,'Ads'),300);
 assert.equal(metric(after,'Disposal Losses'),100);
 // Before: the estimated deduction blocks Net Profit (the warning). After: sale and refund cancel, product back in
 // stock; +120 commission returned by Amazon, -300 advertising, -100 disposal.
 assert.equal(metric(before,'Net Profit'),null);
 assert.equal(metric(after,'Net Profit'),-280);
});

test('real case: refund + reimbursement + adjustment line counts the reimbursement once; units not returned from the amount',()=>{
 const {orderEconomics}=require('../src/order-economics');
 const e=orderEconomics({items:[{active:true,qty:1,itemPrice:3240,totalCost:1810.15}],
  transactions:[{source:'settlement',type:'Order',sku:'S','product sales':'3240','selling fees':'-424.76','fba fees':'-29.07',total:'2786.17'},{source:'settlement',type:'Refund',sku:'S','product sales':'-3240','selling fees':'424.76',total:'-2815.24'},{source:'settlement',type:'Adjustment',description:'FBA Inventory Reimbursement - REVERSAL_REIMBURSEMENT',other:'2841.9',total:'2841.9'}],
  reimbursements:[{amount:2841.9,cashQty:1,inventoryQty:0,reason:'CustomerReturn'}],refunds:[{status:'No return received',qty:0,amount:3240}]});
 assert.equal(e.other.lines.length,0);assert.equal(e.reimbursed.cash,2841.9);assert.equal(e.units.notReturned,1);
 // Owner's rule: reimbursement − cost = 2841.90 − 1810.15. The 29.07 FBA fee is information only.
 assert.equal(e.finalNet,1031.75);
 assert.deepEqual(e.reimbursedCase,{reimbursementMinusCost:1031.75,feesNotReturned:-29.07,valueNotRefunded:0,other:0,cashResult:1002.68});
 // Without the reimbursement report the settlement line is the reimbursement.
 assert.equal(orderEconomics({items:[{active:true,qty:1,itemPrice:3240,totalCost:1810.15}],transactions:[{source:'settlement',type:'Adjustment',description:'FBA Inventory Reimbursement - X',total:'100'}]}).reimbursed.cash,100);
});

test('replacement: zero price is known, its cost counts on the replacement and on the original order',()=>{
 const {normalizeOrder}=require('../src/orders-api');
 const order={orderId:'404-R',createdTime:'2026-11-12T19:34:51Z',lastUpdatedTime:'2026-11-15T07:48:57Z',salesChannel:{channelName:'AMAZON',marketplaceId:'ARBP9OOSHTCHU'},fulfillment:{fulfillmentStatus:'SHIPPED',fulfilledBy:'AMAZON'},associatedOrders:[{orderId:'404-O',associationType:'REPLACEMENT_ORIGINAL_ID'}],
  orderItems:[{orderItemId:'I1',quantityOrdered:1,product:{sellerSku:'S',asin:'A',price:{unitPrice:{amount:0,currencyCode:'EGP'}}},fulfillment:{quantityFulfilled:1,quantityUnfulfilled:0}}]};
 const [line]=normalizeOrder(order,'Novena','ARBP9OOSHTCHU');
 assert.deepEqual([line['item-price'],line['replacement-of']],[0,'404-O']);
 const d=logic.build({products:[{account:'Novena',sku:'S',asin:'A',cost:150}],orders:[{...line,account:'Novena'}],transactions:[],returns:[],shipments:[],reimbursements:[],removals:[],manual:[],fbastock:[],listing:[],ledger:[]},'2026-11-15');
 const row=d.orders[0];assert.equal(row.salesKnown,true);assert.equal(row.priceStatus,'استبدال بسعر صفر');assert.equal(row.replacementOf,'404-O');
 const net=logic.dashboard(d,'2026-11-01','2026-11-15').find(r=>r.metric==='Gross Profit Before Expenses').total;assert.equal(net,-150);
 const {orderEconomics}=require('../src/order-economics');
 const e=orderEconomics({items:[{active:true,qty:1,itemPrice:1000,totalCost:150}],replacements:[{orderId:'404-R',qty:1,totalCost:150}]});
 assert.equal(e.cost.replacement,150);assert.equal(e.cost.net,300);
});

test('a return with no refund 30 days later, inside Finances API coverage, is not deducted',()=>{
 const products=[{account:'Axel',sku:'S',asin:'A',cost:100,price:1000}];
 const s={products,orders:[{account:'Axel',sku:'S',asin:'A','amazon-order-id':'O1','purchase-date':'2026-06-01','order-status':'Shipped','item-status':'Shipped','fulfillment-channel':'Amazon','sales-channel':'Amazon.eg',quantity:1,'item-price':1000}],
  returns:[{account:'Axel',sku:'S',asin:'A','order-id':'O1','return-date':'2026-06-04',quantity:1,'detailed-disposition':'SELLABLE'}],transactions:[],shipments:[],reimbursements:[],removals:[],manual:[],fbastock:[],listing:[],ledger:[]};
 const covered={Axel:{from:'2026-05-19T00:00:00Z',through:'2026-11-13T00:00:00Z'}};
 const closed=logic.build({...s,financeCoverage:covered},'2026-11-15').refunds[0];
 assert.deepEqual([closed.source,closed.amount,closed.estimatedAmount,closed.status],['No refund issued',0,1000,'مرتجع بدون استرداد']);
 assert.equal(logic.dashboard(logic.build({...s,financeCoverage:covered},'2026-11-15'),'2026-06-01','2026-06-30').find(r=>r.metric==='Return Sales Deduction').total,0);
 // Still open: less than 30 days read past the return, or no coverage at all.
 assert.equal(logic.build({...s,financeCoverage:{Axel:{from:'2026-05-19T00:00:00Z',through:'2026-06-20T00:00:00Z'}}},'2026-11-15').refunds[0].source,'Returns report');
 assert.equal(logic.build(s,'2026-11-15').refunds[0].source,'Returns report');
 const {orderEconomics}=require('../src/order-economics');
 const e=orderEconomics({items:[{active:true,qty:1,itemPrice:1000,totalCost:100}],returns:[{qty:1,sellable:true,unitCost:100,salesDeduction:1000}],refunds:[closed]});
 assert.deepEqual([e.refund.refunded,e.refund.estimated,e.refund.noRefund],[0,false,true]);
});
