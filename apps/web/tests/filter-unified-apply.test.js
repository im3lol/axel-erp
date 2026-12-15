import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://unified-filter.test'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage});
const {mountSmartFilter}=await import('../src/components/smart-filter.js');
after(()=>dom.window.close());
const meta={columns:[{k:'status',label:'الحالة',kind:'enum',operators:['eq','in'],options:[{value:'Shipped'},{value:'Cancelled'}]},{k:'amount',label:'القيمة',kind:'number',operators:['gte','between']},{k:'date',label:'التاريخ',kind:'date',operators:['between','gte','lte']}],presets:[]};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function mount(onChange){document.querySelector('main').innerHTML='<div id="filters"></div>';const root=document.querySelector('#filters');return {root,control:mountSmartFilter(root,{meta,name:'orders',key:'unified',initial:{q:'',filters:{match:'all',rules:[{field:'status',op:'eq',value:'Shipped'},{field:'amount',op:'gte',value:10}]}},onChange})};}
function edit(root,selector,value,type='input'){const input=root.querySelector(selector);input.value=value;input.dispatchEvent(new dom.window.Event(type,{bubbles:true}));}
test('one action applies quick and advanced edits together, including a later edit to the same field',async()=>{
 const calls=[];const {root,control}=mount(async next=>{calls.push(next);return true;});
 assert.equal(root.querySelector('.advanced-filters').open,false);
 assert.equal(root.querySelector('[data-toggle]').getAttribute('aria-expanded'),'false');
 assert.equal(root.querySelectorAll('[data-apply]').length,1);
 assert.equal(root.querySelector('[data-quick-form] button'),null);
 edit(root,'[data-quick-enum="status"]','Cancelled','change');
 root.querySelector('[data-toggle]').click();
 edit(root,'[data-value="0"]','25'); // quick status edit appends its rule after amount
 const shipped=root.querySelector('[data-option-list="1"] input[value="Shipped"]');shipped.checked=true;shipped.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
 assert.equal(root.querySelector('[data-quick-enum="status"]').value,'Shipped');
 root.querySelector('[data-apply]').click();await tick();
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0].filters.rules.find(rule=>rule.field==='amount'),{field:'amount',op:'gte',value:'25'});
 assert.equal(calls[0].filters.rules.find(rule=>rule.field==='status').value,'Shipped');
 assert.equal(root.querySelector('.filter-draft-state').hidden,true);control.dispose();
});
test('failed apply keeps confirmed chips; edits made while applying survive the response',async()=>{
 let finish;const {root,control}=mount(()=>new Promise(resolve=>{finish=resolve;}));
 edit(root,'[data-quick-enum="status"]','Cancelled','change');root.querySelector('[data-apply]').click();finish(false);await tick();
 assert.match(root.querySelector('.filter-chips').textContent,/تم الشحن/);
 assert.equal(root.querySelector('.filter-draft-state').hidden,false);
 root.querySelector('[data-apply]').click();edit(root,'[data-quick-from]','2026-11-01');finish(true);await tick();
 assert.equal(control.getState().filters.rules.some(rule=>rule.field==='date'),false);
 assert.equal(root.querySelector('[data-quick-from]').value,'2026-11-01');
 assert.equal(root.querySelector('.filter-draft-state').hidden,false);control.dispose();
});
test('the single apply action rejects an inverted date range without a request',()=>{
 let calls=0;const {root,control}=mount(async()=>{calls++;return true;});
 edit(root,'[data-quick-from]','2026-11-11');edit(root,'[data-quick-to]','2026-11-01');root.querySelector('[data-apply]').click();
 assert.equal(calls,0);assert.match(root.querySelector('.filter-error').textContent,/بداية الفترة/);control.dispose();
});
test('an older apply response cannot overwrite search text typed while it was loading',async()=>{
 let finish;const {root,control}=mount(()=>new Promise(resolve=>{finish=resolve;}));
 edit(root,'[data-search]','first');root.querySelector('[data-apply]').click();edit(root,'[data-search]','second');finish(true);await tick();
 assert.equal(control.getState().q,'first');assert.equal(root.querySelector('[data-search]').value,'second');assert.equal(root.querySelector('.filter-draft-state').hidden,false);control.dispose();
});
