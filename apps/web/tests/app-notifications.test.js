import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<div id="app"></div><div id="toast"></div>',{url:'https://app.test/'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location,CustomEvent:dom.window.CustomEvent,Event:dom.window.Event});
const note={id:7,title:'تحديث اختبار',at:'2026-11-02T10:00:00Z',account:'Axel',kind:'orders',is_read:false};
const fixtures={
 '/api/me':{user:{id:1,username:'owner',name:'Owner',role:'owner',canDashboard:true,pending:null}},
 '/api/workspaces':{workspaces:[{id:'workspace',name:'AXEL',accounts:[{id:'account',name:'Axel',marketplace:'Amazon.eg',color:'blue'}]}]},
 '/api/overview':{metrics:{},accounts:[],missingCosts:0,lowStock:0,openClaims:0,fees:[]},
 '/api/data-status':{accounts:[]},
 '/api/notifications':{rows:[note],unread:5,latestId:7,newUnread:5,newestUnread:note},
 '/api/views/orders':{name:'orders',cols:[{k:'orderId',label:'رقم الطلب'}],rows:[{id:1,orderId:'EXACT-ORDER'}],total:1,baseTotal:1,page:1,pageSize:50,analytics:null,filterMeta:{columns:[],presets:[]},notification:{id:7,title:'تحديث اختبار',exact:true}},'/api/logout':{ok:true},
 '/api/notifications/7/target':{page:'orders',workspaceId:'workspace',accountId:'account'},'/api/notifications/read':{ok:true},
};
globalThis.fetch=async path=>{const key=new URL(path,'https://app.test').pathname;if(!fixtures[key])throw Error('Unexpected endpoint '+key);return {ok:true,json:async()=>fixtures[key]};};
after(async()=>{document.querySelector('#logout')?.click();await new Promise(r=>setImmediate(r));dom.window.close();});
test('the actual app shell mounts a populated bell dropdown and stops its poller on logout',async()=>{
 await import('../src/app.js');await new Promise(r=>setImmediate(r));
 const root=document.querySelector('#notification-center');assert.ok(root);assert.equal(root.querySelector('[data-notice-badge]').textContent,'5');assert.equal(document.querySelector('#notification-count').textContent,'5');
 root.querySelector('[data-notice-bell]').click();await new Promise(r=>setImmediate(r));assert.equal(root.querySelector('[data-notice-panel]').hidden,false);assert.match(root.querySelector('[data-notice-list]').textContent,/تحديث اختبار/);
 root.querySelector('.notice-entry').click();for(let i=0;i<200&&!document.querySelector('#page a[href*="/export?"]');i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(document.querySelector('#page-title').textContent,'الطلبات');assert.match(document.querySelector('#page').textContent,/EXACT-ORDER/);assert.match(document.querySelector('#page').textContent,/عرض السجلات المرتبطة بالإشعار/);
 const download=new URL(document.querySelector('a[href*="/export?"]').getAttribute('href'),'https://app.test');assert.equal(download.searchParams.get('notification'),'7');assert.equal(download.searchParams.get('account'),'account');
 document.querySelector('#logout').click();await new Promise(r=>setImmediate(r));assert.ok(document.querySelector('#auth-form'));assert.equal(document.querySelector('#notification-center'),null);
});

