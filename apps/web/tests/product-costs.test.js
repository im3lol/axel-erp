import {test,after} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://costs.test'});Object.assign(globalThis,{document:dom.window.document,window:dom.window,localStorage:dom.window.localStorage,CustomEvent:dom.window.CustomEvent});
const {mountProductCosts}=await import('../src/components/product-costs.js');after(()=>dom.window.close());
const tick=()=>new Promise(r=>setImmediate(r));
const fixture=()=>({account:{name:'Seller A'},asin:'B000TEST01',selection:{mode:'auto',country:'',manualCost:null,manualNote:'',version:0},effective:{cost:null,reason:'تكاليف مختلفة'},sourceRevision:'v1',canEdit:true,history:[],countries:[{country:'US',selectable:true,cost:10},{country:'UK',selectable:false,status:'تكاليف مختلفة'}],offers:[{country:'US',cost:10,sku:'SKU',source:'Sheet',originalPrice:2,foreignCurrency:'USD'},{country:'UK',cost:20,sku:'SKU2',source:'Sheet'}]});
test('cost panel scopes requests, accepts manual zero, preserves draft after stale error and reloads explicitly',async()=>{
 const requests=[];let current=fixture(),fail=false,saved=0;globalThis.fetch=async(url,options)=>{requests.push({url,options});const body=options.body&&JSON.parse(options.body);if(body){if(fail)return{ok:false,json:async()=>({error:'تغيّر مرجع الشيت'})};current={...current,selection:{...current.selection,...body,version:1},effective:{cost:Number(body.manualCost),basis:'تكلفة يدوية'}};}return{ok:true,json:async()=>current};};
 const root=document.querySelector('main');const editor=mountProductCosts(root,{asin:current.asin,account:'a',workspace:'w',onSaved:async()=>saved++});await tick();
 assert.equal(new URL(requests[0].url,'https://costs.test').searchParams.getAll('account').length,1);assert.match(root.textContent,/US/);assert.equal(root.querySelector('option[value=UK]').disabled,true);
 const form=root.querySelector('form');form.elements.mode.value='manual';form.dispatchEvent(new dom.window.Event('change'));form.elements.manualCost.value='0';form.dispatchEvent(new dom.window.Event('input'));window.confirm=()=>false;assert.equal(editor.canClose(),false);
 form.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await tick();await tick();assert.equal(JSON.parse(requests.at(-1).options.body).manualCost,'0');assert.equal(saved,1);assert.equal(editor.canClose(),true);assert.match(root.textContent,/تم حفظ/);
 fail=true;const f=root.querySelector('form');f.elements.manualCost.value='4';f.dispatchEvent(new dom.window.Event('input'));f.dispatchEvent(new dom.window.Event('submit',{cancelable:true}));await tick();assert.equal(f.elements.manualCost.value,'4');assert.match(root.textContent,/تغيّر/);assert.equal(editor.canClose(),false);assert.equal(f.elements.manualCost.disabled,false);
 editor.dispose();
});
test('readonly and disposed panels cannot save or accept delayed responses',async()=>{
 const root=document.querySelector('main');globalThis.fetch=async()=>({ok:true,json:async()=>({...fixture(),canEdit:false})});let editor=mountProductCosts(root,{asin:'B000TEST01',account:'a',workspace:'w'});await tick();assert.equal(root.querySelector('form'),null);editor.dispose();
 let resolve;globalThis.fetch=()=>new Promise(r=>resolve=r);editor=mountProductCosts(root,{asin:'B000TEST01',account:'a',workspace:'w'});editor.dispose();root.textContent='next product';resolve({ok:true,json:async()=>fixture()});await tick();assert.equal(root.textContent,'next product');
});
test('inventory country-cost action opens the selected seller product and Escape closes it',async()=>{
 Object.assign(globalThis,{location:dom.window.location,sessionStorage:dom.window.sessionStorage});
 const {state}=await import('../src/core.js'),{table}=await import('../src/pages/table.js');state.user={id:1,role:'owner'};state.workspace={id:'w',accounts:[{id:'seller-id',name:'Seller A'}]};state.account=null;
 const requests=[];globalThis.fetch=async url=>{requests.push(url);return{ok:true,json:async()=>url.includes('/api/product-costs/')?fixture():{cols:[{k:'account',label:'الحساب'},{k:'sku',label:'SKU'},{k:'asin',label:'ASIN'},{k:'name',label:'المنتج'}],rows:[{id:1,account:'Seller A',sku:'SKU',asin:'B000TEST01',name:'Product'}],total:1,baseTotal:1,page:1,pageSize:50,filterMeta:{columns:[],presets:[]}}};};
 const root=document.querySelector('main');await table(root,'inventory',{entry:false});root.querySelector('[data-costs]').click();await tick();
 const dialog=root.querySelector('dialog');assert.equal(dialog.open,true);assert.match(dialog.textContent,/Office Price/);const url=new URL(requests.at(-1),'https://costs.test');assert.equal(url.searchParams.get('account'),'seller-id');
 dialog.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(dialog.open,false);
});
