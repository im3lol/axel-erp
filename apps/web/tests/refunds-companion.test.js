import {test} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const env=new JSDOM('<div id="root"></div>',{url:'https://axel.test'});
globalThis.window=env.window;globalThis.document=env.window.document;globalThis.localStorage=env.window.localStorage;globalThis.location=env.window.location;
const {state}=await import('../src/core.js');
const {refundsCompanion}=await import('../src/components/refunds-companion.js');
test('returns page lists what was refunded for the same period and filters, with an export of every line',async()=>{
 state.workspace={id:'ws',slug:'axel',accounts:[]};state.account=null;state.user={id:1};
 const calls=[];
 globalThis.fetch=async url=>{calls.push(String(url));return new Response(JSON.stringify({rows:[{date:'2026-11-03',orderId:'408-1',account:'Novena',sku:'S1',name:'Brush <b>',qty:1,amount:950.5,status:'No return received',reimbursed:null,source:'Refund transaction'}],cols:[],total:1,refundSummary:{amount:950.5,counted:1,orders:1,units:1,notCounted:0}}),{status:200,headers:{'Content-Type':'application/json'}});};
 const root=document.getElementById('root');
 const model={q:'',filters:{match:'all',rules:[{field:'date',op:'between',value:'2026-11-01',to:'2026-11-18'},{field:'disposition',op:'eq',value:'SELLABLE'}]}};
 await refundsCompanion(root,model);
 const asked=new URL(calls[0],'https://axel.test'),filters=JSON.parse(asked.searchParams.get('filters'));
 assert.equal(asked.pathname,'/api/views/refunds');
 assert.deepEqual(filters.rules.map(r=>r.field),['date'],'only filters the refund list also has are carried over');
 assert.match(root.textContent,/950.5/);assert.match(root.textContent,/استرداد بدون رجوع المنتج/);assert.equal(root.querySelector('b'),null,'product names are escaped');
 const exportLink=new URL(root.querySelector('[data-refunds-export]').getAttribute('href'),'https://axel.test');
 assert.equal(exportLink.pathname,'/api/views/refunds/export');assert.equal(JSON.parse(exportLink.searchParams.get('filters')).rules[0].value,'2026-11-01');assert.equal(exportLink.searchParams.get('workspace'),'ws');
});
