const {test}=require('node:test');
const assert=require('node:assert/strict');
const filtering=require('../src/modules/reports/filtering');
const {analytics}=require('../src/modules/reports/analytics');
const cols=[{k:'account',label:'الحساب'},{k:'sku',label:'SKU'},{k:'date',label:'التاريخ',t:'d'},{k:'amount',label:'القيمة',t:'m'},{k:'status',label:'الحالة'}];
const rows=[{account:'Axel',sku:'ABC',date:'2026-11-01T22:30:00Z',amount:0,status:'Shipped'},{account:'Axel',sku:'DEF',date:'2026-11-01',amount:-10,status:'Cancelled'},{account:'Novena',sku:'abc',date:null,amount:null,status:''},{account:'Novena',sku:'GHI',date:'2026-11-02',amount:20,status:'Shipped'}];
const run=(rules,match='all',q='')=>filtering.apply(rows,filtering.parse(new URLSearchParams({filters:JSON.stringify({rules,match}),q}),cols));
test('typed filters combine exact multiple values, inclusive ranges and missing data accurately',()=>{
 assert.equal(run([{field:'status',op:'in',value:['Shipped']},{field:'amount',op:'between',value:0,to:20}]).length,2);
 assert.deepEqual(run([{field:'amount',op:'eq',value:0}]).map(r=>r.sku),['ABC']);
 assert.deepEqual(run([{field:'amount',op:'empty'}]).map(r=>r.sku),['abc']);
 assert.equal(run([{field:'amount',op:'lt',value:0}]).length,1);
 assert.equal(run([{field:'status',op:'eq',value:'Cancelled'},{field:'amount',op:'gte',value:20}],'any').length,2);
 assert.equal(run([{field:'status',op:'eq',value:'Cancelled'},{field:'amount',op:'gte',value:20}],'any','Novena').length,1);
 assert.equal(run([{field:'sku',op:'eq',value:'abc'}]).length,2);
 assert.equal(run([{field:'status',op:'notIn',value:['Shipped']}]).length,1);
});
test('date bounds use Cairo calendar dates, validate real dates and support monthly values',()=>{
 assert.equal(filtering.day('2026-11-01T22:30:00Z'),'2026-11-02');
 assert.equal(filtering.day('2026-11'),'2026-11-01');
 assert.deepEqual(run([{field:'date',op:'between',value:'2026-11-02',to:'2026-11-02'}]).map(r=>r.sku),['ABC','GHI']);
 for(const rule of [{field:'date',op:'eq',value:'2026-02-30'},{field:'amount',op:'between',value:10,to:0},{field:'hash',op:'contains',value:'x'},{field:'amount',op:'contains',value:'1'},{field:'status',op:'in',value:[]}])assert.throws(()=>run([rule]),{status:400});
 assert.throws(()=>filtering.parse(new URLSearchParams({filters:'{bad'}),cols),{status:400});
 const sorted=filtering.sort(rows,filtering.parse(new URLSearchParams({sort:'amount',dir:'desc'}),cols));assert.deepEqual(sorted.map(r=>r.amount),[20,0,-10,null]);
});
test('order charts count unique seller orders, exclude cancelled sales and aggregate all matched lines',()=>{
 const orders=[{id:1,account:'Axel',orderId:'SAME',sku:'A',date:'2026-10-01',qty:1,itemPrice:100,status:'Shipped'},{id:2,account:'Axel',orderId:'SAME',sku:'B',date:'2026-10-01',qty:2,itemPrice:200,status:'Shipped'},{id:3,account:'Novena',orderId:'SAME',sku:'A',date:'2026-10-02',qty:1,itemPrice:50,status:'Shipped'},{id:4,account:'Axel',orderId:'CANCEL',sku:'A',date:'2026-10-02',qty:10,itemPrice:1000,status:'Cancelled'}];
 const result=analytics({name:'orders'},orders,'day');
 assert.equal(result.cards[0].value,3);assert.equal(result.cards[1].value,4);assert.equal(result.cards[2].value,350);assert.equal(result.cards[3].value,1);
 assert.deepEqual(result.charts[0].datasets[0].values,[300,50]);
 assert.equal(result.charts[1].datasets[0].values.reduce((a,b)=>a+b,0),3);
 const mixed=analytics({name:'orders'},[{...orders[0],status:'Pending'},{...orders[1],status:'Shipped'}]);assert.equal(mixed.cards[0].value,1);assert.deepEqual(mixed.charts[1].labels,['حالات متعددة']);assert.deepEqual(mixed.charts[1].datasets[0].values,[1]);
 const finance=analytics({name:'dashboard'},[{metricKey:'Net Profit',metric:'صافي الربح',total:null}]);assert.equal(finance.charts[0].datasets[0].values[0],null);
});
