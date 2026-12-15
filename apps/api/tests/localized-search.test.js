const {test}=require('node:test');
const assert=require('node:assert/strict');
const filtering=require('../src/modules/reports/filtering');
const {localizedColumns}=require('@axel/domain/src/display-labels.mjs');
const cols=[{k:'account',label:'الحساب'},{k:'status',label:'الحالة'},{k:'sku',label:'SKU'},{k:'kind',label:'المصدر'},{k:'country',label:'البلد'}];
const rows=[{id:1,account:'Axel',status:'Shipped',sku:'A-001',kind:'fbastock',country:'US'},{id:2,account:'Axel',status:'Unshipped',sku:'A-002',kind:'orders',country:'UK'},{id:3,account:'Novena',status:'Cancelled',sku:'A-003',kind:'orders',country:'US'}];
const search=(q,source=rows)=>filtering.apply(source,filtering.parse(new URLSearchParams({q}),cols));
test('German and Japanese sheet origins support Arabic search without changing stored country values',()=>{
 const countries=[{country:'Germany',sku:'DE-1'},{country:'Japan',sku:'JP-1'},{country:'US',sku:'US-1'}];
 assert.deepEqual(search('ألمانيا',countries).map(row=>row.country),['Germany']);assert.deepEqual(search('اليابان',countries).map(row=>row.country),['Japan']);
 const presets=require('../src/modules/reports/presets')({name:'sheet-costs',cols});
 for(const value of ['Germany','Japan']){const preset=presets.find(p=>p.filters.rules[0].value===value);assert.ok(preset);assert.deepEqual(filtering.apply(countries,filtering.parse(new URLSearchParams({filters:JSON.stringify(preset.filters)}),cols)).map(row=>row.country),[value]);}
});
test('global search matches shared Arabic labels, original codes and combined account terms without changing rows',()=>{
 const before=structuredClone(rows);
 assert.deepEqual(search('تم الشحن').map(row=>row.id),[1]);
 assert.deepEqual(search('لم يشحن').map(row=>row.id),[2]);
 assert.deepEqual(search('ملغى Novena').map(row=>row.id),[3]);
 assert.deepEqual(search('مخزون Amazon').map(row=>row.id),[1]);
 assert.deepEqual(search('أمريكا').map(row=>row.id),[1,3]);
 assert.deepEqual(search('Shipped').map(row=>row.id),[1,2]); // existing substring search is retained
 assert.deepEqual(search('ملغى',rows.filter(row=>row.account==='Axel')),[]);
 assert.deepEqual(rows,before);
});
test('Arabic option search and schema preserve raw values/counts and custom metadata labels',()=>{
 assert.deepEqual(filtering.options(rows,cols[1],'تم الشحن'),{values:[{value:'Shipped',count:1}],total:1});
 const schema=filtering.schema({cols,rows});assert.equal(schema.find(col=>col.k==='status').labels.Shipped,'تم الشحن');assert.equal(schema.find(col=>col.k==='status').options.find(option=>option.value==='Shipped').count,1);
 const custom={...cols[1],labels:{Shipped:'تسمية مخصصة'}};assert.equal(localizedColumns([custom])[0].labels.Shipped,'تسمية مخصصة');assert.equal(filtering.options(rows,custom,'مخصصة').values[0].value,'Shipped');
});
test('Arabic enum contains searches the label while equality and numeric rules keep their original semantics',()=>{
 const apply=rule=>filtering.apply(rows,filtering.parse(new URLSearchParams({filters:JSON.stringify({match:'all',rules:[rule]})}),cols));
 assert.deepEqual(apply({field:'status',op:'contains',value:'تم الشحن'}).map(row=>row.id),[1]);
 assert.deepEqual(apply({field:'status',op:'eq',value:'Shipped'}).map(row=>row.id),[1]);
 assert.deepEqual(apply({field:'status',op:'eq',value:'تم الشحن'}),[]);
 assert.deepEqual(apply({field:'status',op:'notIn',value:['Shipped']}).map(row=>row.id),[2,3]);
 const labels=filtering.fields([{k:'sku',label:'SKU'}]);assert.equal(labels[0].labels.Shipped,undefined);
 assert.deepEqual(search('Object',[{status:'constructor'}]),[]);
});
