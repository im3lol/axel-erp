const {test}=require('node:test');const assert=require('node:assert/strict');
const {analytics}=require('../src/modules/reports/analytics');
test('order charts never convert missing sale amounts to zero',()=>{
 const result=analytics({name:'orders',cols:[]},[{id:1,account:'Axel',date:'2026-11-01',sku:'A',status:'Shipped',qty:1,itemPrice:null},{id:2,account:'Axel',date:'2026-11-01',sku:'B',status:'Shipped',qty:1,itemPrice:100}]);
 assert.equal(result.cards.find(c=>c.label==='قيمة المبيعات المشحونة').value,null);assert.equal(result.charts.find(c=>c.id==='order-sales').datasets[0].values[0],null);
});
test('quality center scopes missing SKU links, lists coverage gaps and rejects nonfinancial users',async t=>{
 const db=require('../src/database/client'),store=require('../src/repositories/data.repository'),logic=require('@axel/domain'),quality=require('../src/modules/reports/data-quality');
 const sheets=require('../src/integrations/google-sheets');const originals={query:db.query,derived:store.derived,coverage:store.financialCoverage,connection:sheets.connection};t.after(()=>{db.query=originals.query;store.derived=originals.derived;store.financialCoverage=originals.coverage;sheets.connection=originals.connection;});sheets.connection=async()=>({sheetId:'test-sheet'});
 store.derived=async names=>{assert.deepEqual(names,['Axel']);return logic.build({orders:[{account:'Axel',sku:'UNKNOWN','amazon-order-id':'O','purchase-date':'2026-11-01','order-status':'Shipped',quantity:1,'item-price':''}]});};
 db.query=async(sql,args)=>{if(sql.includes('amazon_order_snapshots')){assert.ok(sql.includes('a.id=ANY($1::uuid[])'));assert.deepEqual(args,[['a']]);return {rows:[]};}assert.ok(sql.includes('workspace_id=$1'));assert.deepEqual(args,['w','a']);return {rows:[]};};
 store.financialCoverage=async()=>({complete:false,gaps:[{from:'2026-11-01T00:00:00Z',to:'2026-11-03T00:00:00Z'}]});
 const req={user:{canDashboard:true},query:new URLSearchParams({from:'2026-11-01',to:'2026-11-02'}),scope:{workspace:{id:'w'},account:{id:'a'},accounts:[{id:'a',name:'Axel'}],names:['Axel']}};
 const result=await quality.load(req);assert.equal(result.rows.length,3);const cost=result.rows.find(r=>r.issue==='تكلفة طلب ناقصة'),url=new URL('https://test/'+cost.recordsLink),params=new URLSearchParams(url.hash.split('?')[1]);assert.equal(params.get('workspace'),'w');assert.equal(params.get('account'),'a');assert.equal(JSON.parse(params.get('filters')).rules.find(r=>r.field==='sku').value,'UNKNOWN');
 assert.ok(result.rows.some(r=>r.issue==='مبلغ بيع ناقص'));assert.ok(result.rows.some(r=>r.issue==='تسويات Amazon غير مكتملة'));await assert.rejects(quality.load({...req,user:{canDashboard:false}}),e=>e.status===403);
});
test('financial coverage reports actual holes, not just first and last settlements',async t=>{
 const db=require('../src/database/client'),store=require('../src/repositories/data.repository'),original=db.query;t.after(()=>db.query=original);
 db.query=async()=>({rows:[{start:'2026-11-01T00:00:00Z',end:'2026-11-02T00:00:00Z'},{start:'2026-11-03T00:00:00Z',end:'2026-11-05T00:00:00Z'}]});
 const result=await store.financialCoverage('Axel','2026-11-01','2026-11-04');assert.equal(result.complete,false);assert.deepEqual(result.gaps,[{from:'2026-11-02T00:00:00.000Z',to:'2026-11-03T00:00:00.000Z'}]);
});
