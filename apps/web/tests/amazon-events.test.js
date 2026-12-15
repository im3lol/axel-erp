import{test,after}from'node:test';
import assert from'node:assert/strict';
import{JSDOM}from'jsdom';
const dom=new JSDOM('<main></main><div id="toast"></div>',{url:'https://events.test'});Object.assign(globalThis,{document:dom.window.document,localStorage:dom.window.localStorage});
const{state}=await import('../src/core.js');const{amazonEvents}=await import('../src/pages/amazon-events.js');after(()=>dom.window.close());
test('preparation page keeps AWS pending, scopes settings per account and tests format without enabling live reception',async()=>{
 state.user={id:1,role:'owner'};state.workspace={id:'w',accounts:[{id:'a',name:'Axel',marketplace:'EG'},{id:'b',name:'Novena',marketplace:'EG'}]};state.account=null;const calls=[];
 globalThis.fetch=async(path,options)=>{calls.push([String(path),options]);return{ok:true,json:async()=>String(path).includes('/status')?{types:{ORDER_CHANGE:'طلبات'},counts:[],connections:[],rows:[]}:{ok:true,message:'اختبار محلي بدون تغيير البيانات'}};};
 const root=document.querySelector('main');await amazonEvents(root);assert.equal(root.querySelectorAll('[data-event-form]').length,2);assert.match(root.textContent,/AWS بانتظار التجهيز/);assert.equal(root.querySelector('input[name="enabled"]').checked,false);
 root.querySelector('[data-event-test]').click();await new Promise(r=>setImmediate(r));assert.match(calls.at(-1)[0],/\/test/);assert.equal(JSON.parse(calls.at(-1)[1].body).accountId,'a');assert.match(root.querySelector('[data-event-test-result]').textContent,/اختبار محلي/);
 state.account=state.workspace.accounts[1];await amazonEvents(root);assert.equal(root.querySelectorAll('[data-event-form]').length,1);assert.equal(root.querySelector('[data-event-form]').dataset.eventForm,'b');
});
