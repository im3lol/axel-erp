const {test}=require('node:test');
const assert=require('node:assert/strict');

test('real view, option and CSV handlers agree on Arabic search across all scoped rows, not just a page',async t=>{
 const datasets=require('../src/modules/reports/datasets'),freshness=require('../src/services/source-freshness');
 const originalLoad=datasets.load,originalRead=freshness.read;
 const rows=Array.from({length:35},(_,index)=>({id:index+1,account:'Axel',sku:'SKU-'+index,date:'2026-11-11',status:index<20?'Shipped':index<30?'Unshipped':'Cancelled'})).concat([{id:99,account:'Novena',sku:'OTHER',date:'2026-11-11',status:'Shipped'}]);
 const cols=[{k:'account',label:'الحساب'},{k:'sku',label:'SKU'},{k:'status',label:'الحالة'},{k:'date',label:'التاريخ',t:'d'}];
 datasets.load=async req=>({name:'orders',cols,rows:rows.filter(row=>req.scope.names.includes(row.account))});freshness.read=async()=>[];
 t.after(()=>{datasets.load=originalLoad;freshness.read=originalRead;});
 const routes=require('../src/modules/reports/routes');
 const req={params:{name:'orders'},scope:{names:['Axel'],account:{id:'a',name:'Axel'},workspace:{id:'w',slug:'axel'}},query:new URLSearchParams({q:'تم الشحن',page:'2',pageSize:'10',charts:'0'})};
 const view=await routes['GET /api/views/:name'](req);
 assert.equal(view.total,20);assert.equal(view.baseTotal,35);assert.equal(view.page,2);assert.equal(view.rows.length,10);assert.ok(view.rows.every(row=>row.status==='Shipped'&&row.account==='Axel'));
 assert.equal(view.filterMeta.columns.find(col=>col.k==='status').labels.Shipped,'تم الشحن');
 const csv=(await routes['GET /api/views/:name/export'](req)).download.text;
 assert.equal(csv.split('\r\n').length,21);assert.equal((csv.match(/"Shipped"/g)||[]).length,20);assert.equal(csv.includes('Novena'),false);assert.equal(csv.includes('تم الشحن'),false);
 const options=await routes['GET /api/views/:name/options']({...req,query:new URLSearchParams({field:'status',optionQ:'تم الشحن'})});assert.deepEqual(options,{values:[{value:'Shipped',count:20}],total:1});
});
