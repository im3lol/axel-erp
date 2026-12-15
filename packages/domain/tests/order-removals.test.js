const {test}=require('node:test'),assert=require('node:assert/strict');
const {linkOrderRemovals}=require('../src/order-removals');
const logic=require('../src/logic');
const order=extra=>({account:'A',orderId:'ORDER',merchantOrderId:'REMOVAL',sku:'SKU',salesChannel:'Non-Amazon',salesIncluded:false,salesTreatment:'non_amazon',...extra});
const removal=extra=>({account:'A',orderId:'REMOVAL',sku:'SKU',id:1,...extra});
test('links exact seller, reference and product, including cancelled removal orders',()=>{
 const rows=[order(),order({cancelled:true,salesTreatment:'cancelled'})];linkOrderRemovals(rows,[removal()]);
 for(const row of rows){assert.equal(row.removalReference,'REMOVAL');assert.deepEqual(row.removalRecordIds,[1]);assert.equal(row.salesIncluded,false);}
 assert.equal(rows[0].salesTreatmentLabel,'مسحوبات');assert.equal(rows[1].salesTreatmentLabel,'مسحوبات ملغاة');assert.equal(rows[1].salesTreatment,'cancelled');
});
test('does not infer removals from channel alone, ASIN, a different seller or conflicting product codes',()=>{
 for(const candidate of [removal({account:'B'}),removal({sku:'OTHER',asin:'ASIN'}),removal({orderId:'OTHER'}),removal({sku:'',asin:'ASIN'})]){const row=order({asin:'ASIN'});linkOrderRemovals([row],[candidate]);assert.equal(row.removalReference,'');}
 const row=order({fnsku:'F1'});linkOrderRemovals([row],[removal({fnsku:'F2'})]);assert.equal(row.removalReference,'');
 const sale=order({salesChannel:'Amazon.eg',salesIncluded:true});linkOrderRemovals([sale],[removal()]);assert.equal(sale.removalReference,'');assert.equal(sale.salesIncluded,true);
});
test('ambiguous aliases do not create a link; multiple lines of the same removal stay visible',()=>{
 const ambiguous=order();linkOrderRemovals([ambiguous],[removal(),removal({orderId:'ORDER',id:2})]);assert.equal(ambiguous.removalLinkStatus,'ربط ملتبس');assert.equal(ambiguous.removalReference,'');
 const row=order();linkOrderRemovals([row],[removal(),removal({id:2})]);assert.deepEqual(row.removalRecordIds,[1,2]);
});
test('derived removal navigation leaves quantities, costs and financial metrics unchanged',()=>{
 const input={products:[{account:'A',sku:'SKU',asin:'ASIN',cost:20}],orders:[{account:'A',id:10,sku:'SKU',asin:'ASIN','amazon-order-id':'ORDER','merchant-order-id':'REMOVAL','purchase-date':'2026-11-01','order-status':'Shipped','item-status':'Unshipped','sales-channel':'Non-Amazon',quantity:2,'item-price':''}],removals:[{account:'A',id:1,sku:'SKU','order-id':'REMOVAL','request-date':'2026-11-01','shipped-quantity':2,'removal-fee':5}]};
 const before=logic.build({...input,orders:[]}),after=logic.build(input);
 assert.equal(after.orders[0].removalReference,'REMOVAL');assert.deepEqual(after.removals,before.removals);assert.deepEqual(logic.dashboard(after,'2026-11-01','2026-11-01'),logic.dashboard(before,'2026-11-01','2026-11-01'));
});
