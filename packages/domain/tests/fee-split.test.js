const {test}=require('node:test'),assert=require('node:assert/strict');
const {toTransactionRows}=require('../src/finances-api');
const logic=require('../src/logic');
const money=v=>({currencyCode:'EGP',currencyAmount:v});
const leaf=(type,v)=>({breakdownType:type,breakdownAmount:money(v),breakdowns:[]});
const node=(type,children)=>({breakdownType:type,breakdownAmount:money(children.reduce((n,c)=>n+c.breakdownAmount.currencyAmount,0)),breakdowns:children});
const shipment={transactionId:'T1',transactionType:'Shipment',transactionStatus:'RELEASED',postedDate:'2026-11-10T10:00:00Z',marketplaceDetails:{marketplaceId:'ARBP9OOSHTCHU'},
 relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'O1'}],totalAmount:money(3960-519.16-29.64-12+12),
 items:[{contexts:[{contextType:'ProductContext',sku:'S1',asin:'A1',quantityShipped:1}],totalAmount:money(3960-519.16-29.64-12+12),breakdowns:[
  node('ProductCharges',[leaf('OurPricePrincipal',3960)]),
  node('AmazonFees',[node('Commission',[leaf('Base',-455.4),leaf('Tax',-63.76)]),node('FBAPerUnitFulfillmentFee',[leaf('Base',-26),leaf('Tax',-3.64)]),node('CODChargeback',[leaf('Base',-10.53),leaf('Tax',-1.47)])]),
  node('Other',[leaf('PaymentMethodFeePrincipal',12)])]}]};
test('Finances API order rows keep commission and Pick & Pack apart',()=>{
 const [row]=toTransactionRows(shipment);
 assert.equal(row['selling fees'],'-519.16');assert.equal(row['fba fees'],'-41.64');
 assert.equal(row['fba pick pack'],'-29.64');assert.equal(row['fba cod'],'-12');
 assert.equal(row.other,'12','the detail is part of fba fees, never added again to "other"');
 const columns=['product sales','shipping credits','promotional rebates','selling fees','fba fees','other transaction fees','other'];
 assert.equal(Math.round(columns.reduce((n,k)=>n+Number(row[k]),0)*100)/100,Number(row.total),'columns add up to the total');
});
test('expenses carry each fee type; a settlement line takes the split from the Finances API record of the same line',()=>{
 const order={account:'Axel',sku:'S1',asin:'A1',ukey:'o','amazon-order-id':'O1','purchase-date':'2026-11-09','order-status':'Shipped','item-status':'Shipped',quantity:1,'item-price':3960};
 const settled={account:'Axel',source:'settlement',type:'Order','order id':'O1',sku:'S1','date/time':'2026-11-15T10:00:00+00:00','selling fees':'-519.16','fba fees':'-41.64',other:'12',total:'3411.2','settlement start':'2026-11-01','settlement end':'2026-11-15'};
 const fbaDetail=new Map([['Axel|order|O1|S1',{fba:-41.64,pick:-29.64,ship:0,cod:-12}]]);
 const d=logic.build({orders:[order],transactions:[settled],fbaDetail});
 const e=d.expenses.find(x=>x.orderId==='O1');
 assert.equal(Math.round(e.fees.commission*100)/100,519.16);assert.equal(Math.round(e.fees.pickPack*100)/100,29.64);assert.equal(Math.round(e.fees.cod*100)/100,12);assert.equal(e.fees.other,-12);
 const unsplit=logic.build({orders:[order],transactions:[settled]}).expenses.find(x=>x.orderId==='O1');
 assert.equal(unsplit.fees.pickPack,null,'no Finances API detail: FBA fees stay unsplit, never guessed');
});
