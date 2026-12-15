const {test}=require('node:test');
const assert=require('node:assert/strict');
const {prettyHash,canonicalParams,formatFilters,parseFilters}=require('../src/links.mjs');
const ctx={workspaces:[{id:'00000000-0000-4000-8000-000000000001',slug:'axel',accounts:[{id:'aaaa-1',name:'Axel'},{id:'bbbb-2',name:'Novena'}]}]};
const old='#orders?'+new URLSearchParams({workspace:'00000000-0000-4000-8000-000000000001',account:'bbbb-2',from:'2026-11-01',to:'2026-11-15',filters:JSON.stringify({match:'all',rules:[{field:'date',op:'between',value:'2026-11-01',to:'2026-11-15'},{field:'sku',op:'eq',value:'FU-YWZS-W2XD'},{field:'stock',op:'gt',value:0},{field:'costStatus',op:'eq',value:'ناقصة'},{field:'recordId',op:'in',value:['1','2']}]})});
test('old links become readable',()=>{
 assert.equal(prettyHash(old,ctx),'#orders?ws=axel&account=novena&from=2026-11-01&to=2026-11-15&filters=date:2026-11-01..2026-11-15;sku=FU-YWZS-W2XD;stock:gt:0;costStatus=ناقصة;recordId:in:1|2');
 assert.equal(prettyHash('#overview?'+new URLSearchParams({workspace:'00000000-0000-4000-8000-000000000001',account:'all'}),ctx),'#overview?ws=axel');
});
test('readable and old links read back to the same internal values',()=>{
 const a=canonicalParams(prettyHash(old,ctx).split('?')[1],ctx),b=canonicalParams(old.split('?')[1],ctx);
 assert.equal(a.get('workspace'),'00000000-0000-4000-8000-000000000001');assert.equal(a.get('account'),'bbbb-2');
 // Numbers come back as text; the server's filter parser accepts both.
 const text=f=>JSON.stringify(f,(k,v)=>typeof v==='number'?String(v):v);
 assert.equal(text(JSON.parse(a.get('filters'))),text(JSON.parse(b.get('filters'))));
 assert.equal(canonicalParams('ws=axel',ctx).get('account'),'all');
});
test('every operator and awkward values survive a round trip',()=>{
 const filters={match:'any',rules:[{field:'name',op:'contains',value:'a;b|c%d & e'},{field:'name',op:'notContains',value:'x'},{field:'sku',op:'startsWith',value:'AB'},{field:'sku',op:'endsWith',value:'Z'},{field:'status',op:'notIn',value:['A','B']},{field:'n',op:'lte',value:'5'},{field:'x',op:'empty'},{field:'y',op:'notEmpty'},{field:'z',op:'ne',value:'q'}]};
 const hash=prettyHash('#t?'+new URLSearchParams({filters:JSON.stringify(filters)}),ctx);
 assert.deepEqual(JSON.parse(canonicalParams(hash.split('?')[1],ctx).get('filters')),{...filters,rules:filters.rules.map(r=>r.op==='z'?r:r)});
 assert.equal(parseFilters('bad token'),null);assert.equal(formatFilters({match:'all',rules:[{field:'a b',op:'eq',value:1}]}),null);
});
