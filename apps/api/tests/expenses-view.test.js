const {test}=require('node:test'),assert=require('node:assert/strict');
const views=require('../src/modules/reports/views')({});
test('the expenses list is Amazon\'s lines on the Cairo day Amazon recorded them, with Amazon\'s own fee columns',()=>{
 const pay=(t,extra)=>({t,amazonAt:'2026-10-31T22:13:00.000Z',amazonDate:'2026-11-01',released:true,category:'FBA Fees',...extra});
 const d={payments:[
  pay({id:1,account:'Novena',source:'settlement','settlement id':'S1',type:'Order','order id':'O1',sku:'S1','selling fees':'-519.16','fba fees':'-41.64',other:'12'},{fees:{commission:519.16,fba:41.64,pickPack:29.64,shipping:0,cod:12,otherFee:0,other:-12},cost:548.8}),
  pay({id:2,account:'Novena',source:'settlement',type:'Service Fee',description:'Cost of Advertising','other transaction fees':'-6835.91',other:'-957.03'},{category:'Ads',fees:{commission:0,fba:0,pickPack:null,shipping:null,cod:null,otherFee:6835.91,other:957.03},cost:7792.94}),
  pay({id:3,account:'Novena',source:'finances','transaction status':'Deferred',type:'Order','order id':'O2',sku:'S2','selling fees':'-80','fba fees':'-20'},{released:false,fees:{commission:80,fba:20,pickPack:null,shipping:null,cod:null,otherFee:0,other:0},cost:100}),
  pay({id:4,account:'Novena',source:'finances',type:'Transfer'},{category:'EXCLUDE - Transfer',fees:null,cost:0})]};
 const rows=views.expenses.rows(d);
 assert.deepEqual(rows.map(r=>r.orderId||r.type),['O1','Service Fee','O2'],'deferred lines are in Amazon\'s report; transfers are not expenses');
 const [order,ads,deferred]=rows;
 assert.equal(order.date,'2026-11-01');assert.equal(order.sellingFees,-519.16);assert.equal(order.fbaFees,-41.64);assert.equal(order.other,12);assert.equal(order.amount,548.8);
 assert.equal(ads.otherTransactionFees,-6835.91);assert.equal(ads.other,-957.03);assert.equal(deferred.status,'Deferred');
 for(const k of ['pickPack','codFee','shippingFee','fbaOther'])assert.equal(views.expenses.cols.some(c=>c.k===k),false,'no split of Amazon\'s fba fees column');
});
