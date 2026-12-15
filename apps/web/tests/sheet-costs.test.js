import{test,after}from'node:test';
import assert from'node:assert/strict';
import{JSDOM}from'jsdom';
const dom=new JSDOM('<main></main><div id="toast"></div>',{url:'https://sheet.test'});
globalThis.document=dom.window.document;globalThis.localStorage=dom.window.localStorage;
const{state}=await import('../src/core.js');
const{sheetCosts}=await import('../src/pages/sheet-costs.js');
after(()=>dom.window.close());
test('sheet page identifies snapshot and EGP costs, filters US/UK above table and carries account scope',async()=>{
 state.user={id:1,role:'owner'};state.workspace={id:'workspace'};state.account={id:'account'};
 const requests=[];globalThis.fetch=async url=>{requests.push(String(url));return{ok:true,json:async()=>String(url).includes('/api/sheets/status')?{source:{tab:'Master sheet 1.0',url:'https://docs.google.com/spreadsheets/d/example/edit'},rows:2,missingCosts:0,configured:false,automatic:false}:{cols:[{k:'country',label:'بلد الشراء'},{k:'cost',label:'Office Price EGP',t:'m'}],filterMeta:{columns:[{k:'country',label:'بلد الشراء',kind:'enum',operators:['eq'],options:[{value:'US',count:1},{value:'UK',count:1}]}],presets:[]},rows:[{country:'UK',cost:123}],page:1,pageSize:50,total:1,baseTotal:2,analytics:null}};};
 const root=document.querySelector('main');await sheetCosts(root);assert.match(root.textContent,/التحديث التلقائي غير مفعّل/);assert.match(root.textContent,/EGP/);assert.equal(root.querySelector('[data-sheet-sync]'),null);
 root.querySelector('[data-country="UK"]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 const request=new URL(requests.at(-1),'https://sheet.test');assert.equal(request.searchParams.get('account'),'account');assert.equal(JSON.parse(request.searchParams.get('filters')).rules[0].value,'UK');
 assert.ok(root.querySelector('.table-filter').compareDocumentPosition(root.querySelector('table'))&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
 for(const country of ['Germany','Japan']){
  root.querySelector('[data-country="'+country+'"]').click();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
  const filtered=new URL(requests.at(-1),'https://sheet.test');assert.equal(filtered.searchParams.get('account'),'account');assert.equal(JSON.parse(filtered.searchParams.get('filters')).rules[0].value,country);
 }
 assert.match(root.querySelector('[data-country="Germany"]').textContent,/ألمانيا/);assert.match(root.querySelector('[data-country="Japan"]').textContent,/اليابان/);
});
