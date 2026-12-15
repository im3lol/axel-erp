import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main><div id="toast"></div>',{url:'https://sharing.test'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,location:dom.window.location,sessionStorage:dom.window.sessionStorage,localStorage:dom.window.localStorage});
const {table}=await import('../src/pages/table.js');
const {state}=await import('../src/core.js');
const {sharedViewHref,readSharedView,shareUrl}=await import('../src/components/list-sharing.js');
after(()=>dom.window.close());
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const initial={name:'orders',workspace:'w',account:'a',model:{q:'SKU A&B',filters:{match:'all',rules:[{field:'status',op:'eq',value:'Shipped'}]}},page:3,pageSize:25,sort:'date',dir:'desc',bucket:'week'};
const meta={columns:[{k:'status',label:'الحالة',kind:'enum',operators:['eq'],options:[{value:'Shipped'},{value:'Cancelled'}]},{k:'date',label:'التاريخ',kind:'date',operators:['between']}],presets:[]};
function setup(){state.user={id:1,role:'owner'};state.workspace={id:'w',accounts:[{id:'a',name:'Axel'}]};state.account=state.workspace.accounts[0];localStorage.clear();document.querySelector('main').innerHTML='';}
test('shared view overrides local filters, restores paging/sort and copies only a confirmed scoped view',async()=>{
 setup();location.hash=sharedViewHref(initial);localStorage.setItem('axel.filters.v1:1:w:a:orders',JSON.stringify({q:'wrong',filters:{match:'all',rules:[]}}));let copied,finish;const calls=[];
 Object.defineProperty(window.navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value;}}});
 globalThis.fetch=async path=>{calls.push(new URL(path,location.origin));const p=calls.at(-1).searchParams;return{ok:true,json:async()=>({rows:[],cols:[{k:'date',label:'التاريخ',t:'d'},{k:'status',label:'الحالة'}],filterMeta:meta,page:Number(p.get('page')),pageSize:Number(p.get('pageSize')),total:100,baseTotal:200})};};
 const root=document.querySelector('main');await table(root,'orders',{entry:false});const p=calls[0].searchParams;
 for(const [key,value]of Object.entries({q:initial.model.q,page:'3',pageSize:'25',sort:'date',dir:'desc',bucket:'week',workspace:'w',account:'a'}))assert.equal(p.get(key),value);
 root.querySelector('[data-share-view]').click();await tick();let copiedParams=new URLSearchParams(new URL(copied).hash.split('?')[1]);assert.deepEqual(readSharedView(copiedParams,'orders').model,initial.model);assert.equal(copiedParams.get('restore'),null);
 const status=root.querySelector('[data-quick-enum]');status.value='Cancelled';status.dispatchEvent(new dom.window.Event('change',{bubbles:true}));assert.equal(root.querySelector('[data-share-view]').disabled,true);
 globalThis.fetch=()=>new Promise(resolve=>{finish=resolve;});root.querySelector('[data-apply]').click();assert.equal(root.querySelector('[data-share-view]').disabled,true);finish({ok:false,status:503,json:async()=>({error:'offline'})});await tick();await tick();assert.equal(root.querySelector('[data-share-view]').disabled,true);
 root.querySelector('[data-list-restore]').click();assert.equal(root.querySelector('[data-share-view]').disabled,false);
 Object.defineProperty(window.navigator,'clipboard',{configurable:true,value:undefined});root.querySelector('[data-share-view]').click();await tick();const input=root.querySelector('[data-share-fallback] input');assert.ok(input.readOnly);assert.equal(document.activeElement,input);assert.equal(new URL(input.value).origin,location.origin);
 const search=root.querySelector('[data-search]');search.value='new draft';search.dispatchEvent(new dom.window.Event('input',{bubbles:true}));assert.equal(root.querySelector('[data-share-fallback]'),null);assert.equal(root.querySelector('[data-share-view]').disabled,true);document.querySelector('main').innerHTML='';
});
test('a shared sync table does not filter its sibling, and finance definitions survive a round trip',async()=>{
 setup();const sync={...initial,name:'sync-jobs',model:{q:'job',filters:{match:'all',rules:[]}}};location.hash=sharedViewHref(sync);assert.match(location.hash,/^#sync\?/);
 const params=new URLSearchParams(location.hash.split('?')[1]);assert.equal(readSharedView(params,'sync-logs'),null);
 let request;globalThis.fetch=async path=>{request=new URL(path,location.origin).searchParams;return{ok:true,json:async()=>({rows:[],cols:[],filterMeta:{columns:[],presets:[]},total:0,baseTotal:0,page:1,pageSize:50})};};await table(document.querySelector('main'),'sync-logs',{entry:false});assert.equal(request.get('q'),'');assert.equal(request.get('page'),'1');
 const report=sharedViewHref({...initial,name:'report-details',extra:{report:'dashboard',metric:'Net Profit',from:'2026-11-01',to:'2026-11-11',secret:'never share this'}}),p=new URLSearchParams(report.split('?')[1]);assert.equal(p.get('metric'),'Net Profit');assert.equal(p.get('from'),'2026-11-01');assert.equal(p.get('to'),'2026-11-11');assert.equal(p.has('secret'),false);
});
test('malformed shared navigation is rejected before loading any table data',async()=>{
 setup();location.hash='#orders?view=1&table=orders&page=-1';let called=false;globalThis.fetch=async()=>{called=true;throw Error('must not request');};const root=document.querySelector('main');await table(root,'orders',{entry:false});assert.equal(called,false);assert.match(root.querySelector('[role="alert"]').textContent,/غير صالحة/);assert.equal(root.querySelector('a').hash,'#orders');
 for(const fields of [{pageSize:'999'},{dir:'bad'},{filters:'null'},{filters:'{oops'},{bucket:'year'}])assert.throws(()=>readSharedView(new URLSearchParams({view:'1',table:'orders',...fields}),'orders'));
});
test('localhost shares use the configured company origin while LAN and public links keep their current origin',()=>{
 const lan='http://desktop-bjadplu:3000',href=sharedViewHref(initial);
 assert.equal(shareUrl(href,new URL('http://localhost:3000/'),lan),lan+'/'+href);
 assert.equal(shareUrl(href,new URL('http://127.0.0.1:3000/'),lan),lan+'/'+href);
 assert.equal(shareUrl(href,new URL('https://axel.example/'),lan),'https://axel.example/'+href);
 assert.equal(shareUrl(href,new URL(lan),lan),lan+'/'+href);
 assert.equal(shareUrl(href,new URL('http://localhost:3000/'),'javascript:alert(1)'),'http://localhost:3000/'+href);
});
