import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://inventory-context.test/#inventory'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location,sessionStorage:dom.window.sessionStorage});
const {inventoryPage}=await import('../src/pages/inventory.js');
const {sourceStatus}=await import('../src/components/source-status.js');
const {state,dateTime}=await import('../src/core.js');
after(()=>dom.window.close());
test('inventory keeps dated sheet snapshot separate from successful Amazon checks and retains product entry',async()=>{
 state.user={id:1,role:'owner'};state.workspace={id:'workspace',accounts:[{id:'a',name:'Axel'}]};state.account=null;
 const sheetDate='2026-11-02T10:00:00Z',amazonDate='2026-11-11T10:00:00Z';
 globalThis.fetch=async path=>({ok:true,json:async()=>String(path).includes('/sheets/status')?{automatic:false,snapshotAt:sheetDate,rows:1460}:{rows:[],cols:[],page:1,pageSize:50,total:0,baseTotal:0,filterMeta:{columns:[],presets:[]},inventorySummary:{records:0,stock:0,available:0,inbound:0,stockValue:null,missingCost:0},sources:[{account:'Axel',accountId:'a',label:'المخزون',kind:'stock',state:'fresh',lastSuccess:amazonDate}]}});
 const root=document.querySelector('main');await inventoryPage(root);
 const costs=root.querySelector('.inventory-cost-reference');assert.match(costs.querySelector('summary').textContent,/التحديث التلقائي متوقف/);assert.ok(costs.querySelector('summary').textContent.includes(dateTime(sheetDate)));assert.equal(costs.open,false);
 assert.ok(root.querySelector('.source-status summary').textContent.includes(dateTime(amazonDate)));
 assert.match(root.querySelector('.source-status-body').textContent,/لا يحدّث مرجع تكلفة/);
 assert.match(root.querySelector('.inventory-summary').textContent,/غير مكتمل/);
 assert.ok(root.querySelector('.inventory-actions #entry-form'),'manual entry remains accessible in the actions area');
 assert.ok(root.querySelector('.table-filter').compareDocumentPosition(root.querySelector('.table-results'))&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
});
test('Amazon summary exposes the oldest successful check and does not hide unknown sources behind a recent one',()=>{
 const root=document.querySelector('main');state.workspace={id:'workspace'};state.account=null;
 const sources=[{account:'A',accountId:'a',kind:'stock',label:'المخزون',state:'fresh',lastSuccess:'2026-11-11T10:00:00Z'},{account:'B',accountId:'b',kind:'stock',label:'المخزون',state:'stale',lastSuccess:'2026-11-01T10:00:00Z'}];
 sourceStatus(root,sources);assert.ok(root.querySelector('summary').textContent.includes(dateTime(sources[1].lastSuccess)));assert.match(root.querySelector('summary').textContent,/تحتاج مراجعة/);
 sources[1]={...sources[1],state:'unknown',lastSuccess:null};sourceStatus(root,sources);assert.match(root.querySelector('summary').textContent,/بعض أوقات الفحص غير متاحة/);
});
