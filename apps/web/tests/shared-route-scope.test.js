import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://shared-route.test/#orders?workspace=w&account=b&view=1&table=orders&q=shared&page=2&pageSize=25&sort=date&dir=desc&bucket=week'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,sessionStorage:dom.window.sessionStorage,location:dom.window.location,CustomEvent:dom.window.CustomEvent,Event:dom.window.Event});
localStorage.setItem('axel.account','a');
const requests=[];globalThis.fetch=async path=>{const url=new URL(path,location.origin),key=url.pathname;let data;
 if(key==='/api/me')data={user:{id:1,name:'Member',role:'member'}};
 else if(key==='/api/workspaces')data={workspaces:[{id:'w',name:'AXEL',accounts:[{id:'a',name:'A'},{id:'b',name:'B'}]}]};
 else if(key==='/api/notifications')data={rows:[],unread:0,latestId:0};
 else if(key.startsWith('/api/views/')){requests.push(url);data={rows:[],cols:[{k:'date',label:'التاريخ',t:'d'}],filterMeta:{columns:[],presets:[]},total:50,baseTotal:50,page:2,pageSize:25};}
 else if(key==='/api/logout')data={ok:true};else throw Error('Unexpected '+key);return{ok:true,json:async()=>data};};
const wait=async condition=>{for(let i=0;i<100&&!condition();i++)await new Promise(resolve=>setTimeout(resolve,5));assert.ok(condition());};
after(async()=>{document.querySelector('#logout')?.click();await new Promise(resolve=>setImmediate(resolve));dom.window.close();});
test('shared routes select an authorized account before requesting data and reject inaccessible scopes',async()=>{
 await import('../src/app.js');await wait(()=>document.querySelector('[data-share-view]'));assert.equal(requests[0].searchParams.get('account'),'b');assert.equal(requests[0].searchParams.get('workspace'),'w');assert.equal(requests[0].searchParams.get('q'),'shared');assert.equal(requests[0].searchParams.get('page'),'2');
 const count=requests.length;location.hash='#orders?workspace=unavailable&account=unknown&view=1&table=orders';await wait(()=>document.querySelector('#page-title').textContent==='الرابط غير متاح');assert.equal(requests.length,count);assert.match(document.querySelector('#page').textContent,/ليس لديك وصول/);
});
