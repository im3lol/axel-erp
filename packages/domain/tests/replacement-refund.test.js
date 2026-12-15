const {test}=require('node:test'),assert=require('node:assert/strict');
const {toTransactionRows}=require('../src/finances-api');
const logic=require('../src/logic');
const {orderEconomics}=require('../src/order-economics');
const money=v=>({currencyCode:'EGP',currencyAmount:v});
const leaf=(type,v)=>({breakdownType:type,breakdownAmount:money(v),breakdowns:[]});
const node=(type,c)=>({breakdownType:type,breakdownAmount:money(c.reduce((n,x)=>n+x.breakdownAmount.currencyAmount,0)),breakdowns:c});
test('a refund counts the product value only, not the COD fee the buyer paid',()=>{
 const refund={transactionId:'R1',transactionType:'Refund',transactionStatus:'RELEASED',postedDate:'2026-11-12T10:00:00Z',marketplaceDetails:{marketplaceId:'ARBP9OOSHTCHU'},
  relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'402-4383347-4513146'}],totalAmount:money(-2405.15),
  items:[{contexts:[{contextType:'ProductContext',sku:'W8-K4HD-RMDQ',asin:'B0DNM798MB',quantityShipped:1}],totalAmount:money(-2405.15),breakdowns:[
   node('ProductCharges',[leaf('OurPricePrincipal',-2750)]),node('Shipping',[leaf('ShippingPrincipal',-20)]),node('PromoRebates',[leaf('ShippingDiscount',20)]),
   node('AmazonFees',[node('Commission',[leaf('Base',302.5),leaf('Tax',42.35)]),node('CODChargeback',[leaf('Base',10.53),leaf('Tax',1.47)])]),
   node('Other',[leaf('PaymentMethodFeePrincipal',-12)])]}]};
 const [row]=toTransactionRows(refund);
 assert.equal(row['product sales'],'-2750');assert.equal(row.other,'-12');
});
test('a returned order that Amazon replaced is marked, and is not a customer refund',()=>{
 const order=(id,extra={})=>({account:'Novena',sku:'S4',asin:'B09',ukey:id,'amazon-order-id':id,'purchase-date':'2026-11-09','order-status':'Shipped','item-status':'Shipped',quantity:1,'item-price':1320,...extra});
 const d=logic.build({products:[{account:'Novena',sku:'S4',asin:'B09',cost:500,costKnown:true}],
  orders:[order('404-2738542-2805107'),order('404-8409453-1446727',{'item-price':0,'replacement-of':'404-2738542-2805107','purchase-date':'2026-11-12'})],
  returns:[{account:'Novena','order-id':'404-2738542-2805107',sku:'S4',asin:'B09',quantity:1,'return-date':'2026-11-15','detailed-disposition':'DEFECTIVE',reason:'DAMAGED_BY_FC'}]},'2026-11-18');
 const r=d.returns.find(x=>x.orderId==='404-2738542-2805107');
 assert.equal(r.replaced,true);assert.equal(r.replacementOrderId,'404-8409453-1446727');
 assert.equal(d.refunds.some(x=>x.orderId==='404-2738542-2805107'),false,'no refund line');
 assert.equal(d.deductions.some(x=>x.orderId==='404-2738542-2805107'),false,'no sales deduction');
 const e=orderEconomics({items:[{active:true,qty:1,itemPrice:1320,totalCost:500}],returns:[{qty:1,salesDeduction:1320}],replacements:[{orderId:'404-8409453-1446727',totalCost:500}]});
 assert.equal(e.refund.refunded,0);assert.equal(e.refund.replaced,true);assert.equal(e.refund.estimated,false);
});
