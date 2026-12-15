import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';

// No server, credentials or network: exercise the picker against synthetic workspaces.
const dom=new JSDOM('<main><div id="picker"></div><button id="outside">Outside</button></main>',{url:'https://axel.test'});
globalThis.document=dom.window.document;
globalThis.localStorage=dom.window.localStorage;
const {state,fmt,dateTime}=await import('../src/core.js');
const {mountScopeSwitcher}=await import('../src/components/scope-switcher.js');
after(()=>dom.window.close());

test('picker opens, searches, selects account/workspace and supports keyboard dismissal',()=>{
 state.workspaces=[{id:'one',name:'AXEL Workspace',accounts:[{id:'axel',name:'Axel',marketplace:'Amazon.eg',color:'blue'},{id:'novena',name:'Novena',marketplace:'Amazon.eg',color:'purple'}]},{id:'two',name:'Other workspace',accounts:[{id:'other',name:'Other seller',marketplace:'Amazon.eg'}]}];
 state.workspace=state.workspaces[0];state.account=null;
 const selected=[],root=document.querySelector('#picker');
 const cleanup=mountScopeSwitcher(root,(workspace,account)=>selected.push([workspace,account]));
 const trigger=root.querySelector('.scope-trigger'),panel=root.querySelector('.scope-options'),search=root.querySelector('.scope-search');
 assert.equal(panel.hidden,true);
 trigger.click();assert.equal(panel.hidden,false);assert.equal(trigger.getAttribute('aria-expanded'),'true');assert.equal(document.activeElement,search);
 search.value='nov';search.dispatchEvent(new dom.window.Event('input'));
 assert.equal(root.querySelector('[data-account="axel"]').hidden,true);
 assert.equal(root.querySelector('[data-account="novena"]').hidden,false);
 assert.equal(root.querySelectorAll('section')[1].hidden,true);
 root.querySelector('[data-account="novena"]').click();assert.deepEqual(selected.pop(),['one','novena']);assert.equal(panel.hidden,true);
 trigger.click();search.value='';search.dispatchEvent(new dom.window.Event('input'));
 search.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
 assert.equal(document.activeElement.dataset.account,'all');
 document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(panel.hidden,true);assert.equal(document.activeElement,trigger);
 trigger.click();root.querySelector('[data-workspace="two"][data-account="all"]').click();assert.deepEqual(selected.pop(),['two','all']);
 trigger.click();document.querySelector('#outside').dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));assert.equal(panel.hidden,true);
 trigger.click();search.value='absent';search.dispatchEvent(new dom.window.Event('input'));assert.equal(root.querySelector('.scope-no-results').hidden,false);
 cleanup();
});
test('numbers and Cairo timestamps consistently use Latin digits',()=>{
 assert.equal(fmt(1234567.89),'1,234,567.89');assert.equal(fmt(-1234.5),'-1,234.5');assert.equal(fmt(null),'غير مكتمل');
 const stamp=dateTime('2026-11-02T09:00:00Z');assert.match(stamp,/2026/);assert.doesNotMatch(stamp,/[٠-٩۰-۹]/);
});
