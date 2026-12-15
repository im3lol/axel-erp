import {test,after} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://filters.test'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage});after(()=>dom.window.close());
const {mountSmartFilter}=await import('../src/components/smart-filter.js');const tick=()=>new Promise(r=>setImmediate(r));
const period={field:'date',op:'between',value:'2026-11-01',to:'2026-11-12'},account={field:'account',op:'eq',value:'A'};
const meta={columns:[{k:'account',label:'الحساب',kind:'enum',operators:['eq','in'],options:[{value:'A',count:2},{value:'B',count:3}]},{k:'date',label:'التاريخ',kind:'date',operators:['between','gte','lte']},{k:'costStatus',label:'حالة القيمة',kind:'enum',operators:['eq','in'],options:[{value:'ناقصة',count:2},{value:'متاحة',count:3}]},{k:'asin',label:'ASIN',kind:'text',operators:['eq','in','contains']}],presets:[{label:'القيم الناقصة',filters:{match:'all',rules:[{field:'costStatus',op:'eq',value:'ناقصة'}]}}]};
function setup(){document.querySelector('main').innerHTML='<div id="filters"></div>';const root=document.querySelector('#filters'),calls=[];const control=mountSmartFilter(root,{name:'report-details',key:'context',meta,initial:{q:'',filters:{match:'all',rules:[period,account]}},onChange:async next=>{calls.push(next);return true;}});return{root,control,calls};}
test('shortcuts compose and toggle without discarding period/account; facets preserve zero-count selection',async()=>{
 const {root,control,calls}=setup();root.querySelector('[data-preset]').click();await tick();assert.equal(calls.at(-1).filters.rules.length,3);assert.deepEqual(calls.at(-1).filters.rules.slice(0,2),[period,account]);
 control.updateMeta({account:{values:[{value:'B',count:5}]}},[2]);assert.equal(root.querySelector('[data-quick-enum="account"]').value,'A');assert.match(root.querySelector('[data-quick-enum="account"]').textContent,/A \(0\)/);assert.equal(root.querySelector('[data-preset-count]').textContent,'(2)');
 root.querySelector('[data-preset]').click();await tick();assert.deepEqual(calls.at(-1).filters.rules,[period,account]);control.dispose();
});
test('batch identifier matching preserves scope rules, deduplicates codes and enforces limits',async()=>{
 const {root,control,calls}=setup();root.querySelector('[data-batch-values]').value='B001\n B002 \nB001';root.querySelector('[data-batch-apply]').click();await tick();assert.deepEqual(calls.at(-1).filters.rules.slice(0,2),[period,account]);assert.deepEqual(calls.at(-1).filters.rules[2],{field:'asin',op:'in',value:['B001','B002']});
 const before=calls.length;root.querySelector('[data-batch-values]').value=Array.from({length:101},(_,i)=>'ASIN'+i).join('\n');root.querySelector('[data-batch-apply]').click();await tick();assert.equal(calls.length,before);assert.match(root.querySelector('.filter-error').textContent,/100/);control.dispose();
});
