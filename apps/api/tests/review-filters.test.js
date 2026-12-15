const {test}=require('node:test');const assert=require('node:assert/strict');
const filtering=require('../src/modules/reports/filtering');const {reviewActions}=require('../src/modules/reports/review-actions');
const {compose}=require('../src/modules/reports/preset-composition');
test('review actions isolate the metric cause and preserve account, period and exact missing condition',()=>{
 const scope={workspace:{id:'w'},account:{id:'a'}},summary={from:'2026-11-01',to:'2026-11-12',missingSales:20,missingCosts:2,fees:[{complete:false}],lifecycleIssues:[{reason:'إعدام يحتاج تسوية تكلفة'}]};
 const sales=reviewActions(scope,summary,'Gross Sales');assert.equal(sales.length,1);assert.equal(sales[0].key,'sales');assert.equal(sales[0].count,20);
 const params=new URLSearchParams(sales[0].href.split('?')[1]);assert.equal(params.get('account'),'a');assert.equal(params.get('workspace'),'w');assert.equal(params.get('from'),summary.from);assert.equal(params.get('q'),'');
 const rules=JSON.parse(params.get('filters')).rules;assert.ok(rules.some(r=>r.field==='salesStatus'&&r.value==='ناقصة'));assert.ok(rules.some(r=>r.field==='salesTreatment'&&r.value==='sale'));assert.ok(rules.some(r=>r.to===summary.to));
 assert.deepEqual(reviewActions(scope,summary,'Orders Product Cost').map(a=>a.key),['cost']);assert.equal(reviewActions(scope,summary,'Net Profit').length,4);
});
test('facet counts honor account/date/search while excluding only the selected facet field',()=>{
 const rows=[{account:'A',status:'Shipped',sku:'X',date:'2026-11-02'},{account:'A',status:'Pending',sku:'Y',date:'2026-11-02'},{account:'B',status:'Pending',sku:'Z',date:'2026-11-02'},{account:'A',status:'Pending',sku:'OLD',date:'2025-01-01'}],cols=[{k:'account',label:'الحساب'},{k:'status',label:'الحالة'},{k:'sku',label:'SKU'},{k:'date',label:'التاريخ',t:'d'}];
 const rules=[{field:'account',op:'eq',value:'A'},{field:'date',op:'gte',value:'2026-11-01'},{field:'status',op:'eq',value:'Shipped'}];
 const plan=filtering.parse(new URLSearchParams({filters:JSON.stringify({match:'all',rules})}),cols);
 assert.deepEqual(filtering.facetRows(rows,plan,'status').map(r=>r.sku),['X','Y']);assert.deepEqual(filtering.apply(rows,plan).map(r=>r.sku),['X']);
 const searched=filtering.parse(new URLSearchParams({q:'X',filters:JSON.stringify({match:'all',rules})}),cols);assert.deepEqual(filtering.facetRows(rows,searched,'status').map(r=>r.sku),['X']);
});
test('presets retain independent restrictions and record identifiers do not pollute global search',()=>{
 const period={field:'date',op:'gte',value:'2026-11-01'},account={field:'account',op:'eq',value:'A'};
 const result=compose({match:'all',rules:[period,account,{field:'costStatus',op:'eq',value:'متاحة'}]},{match:'all',rules:[{field:'costStatus',op:'eq',value:'ناقصة'}]});assert.deepEqual(result.rules.slice(0,2),[period,account]);assert.equal(result.rules.length,3);assert.equal(result.rules[2].value,'ناقصة');
 const cols=[{k:'sku',label:'SKU'},{k:'recordId',label:'معرّف السجل',searchable:false}],rows=[{sku:'A',recordId:'999'}];
 assert.equal(filtering.apply(rows,filtering.parse(new URLSearchParams({q:'999'}),cols)).length,0);
 assert.equal(filtering.apply(rows,filtering.parse(new URLSearchParams({filters:JSON.stringify({match:'all',rules:[{field:'recordId',op:'eq',value:'999'}]})}),cols)).length,1);
});
