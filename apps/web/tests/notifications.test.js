import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<span id="notification-count"></span><main></main><button id="outside">Outside</button>',{url:'https://notices.test'});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,Event:dom.window.Event,CustomEvent:dom.window.CustomEvent});
const {createNotificationCenter}=await import('../src/components/notification-center.js');
const {createNotificationSound}=await import('../src/components/notification-sound.js');
after(()=>dom.window.close());
const tick=()=>new Promise(r=>setImmediate(r));
test('clicking a notification resolves its scoped target, marks it read and navigates; read button stays separate',async()=>{
 globalThis.location=dom.window.location;
 const calls=[];globalThis.fetch=async(path,options)=>{calls.push([String(path),options]);return{ok:true,json:async()=>String(path).includes('/target')?{page:'orders',workspaceId:'workspace',accountId:'axel-id'}:{ok:true}};};
 const env=setup(async()=>({rows:[fixture(91)],unread:1,latestId:91,newUnread:0}));
 await env.center.mount(env.root);env.root.querySelector('.notice-entry').click();await tick();await tick();
 assert.match(location.hash,/^#orders\?notification=91/);assert.match(location.hash,/account=axel-id/);assert.match(calls[0][0],/workspace=workspace&account=all/);assert.equal(JSON.parse(calls[1][1].body).id,91);
 assert.equal(env.root.querySelector('[data-notice-panel]').hidden,true);env.center.stop();delete globalThis.location;
});
const fixture=id=>({id,at:'2026-11-02T10:00:00Z',title:'تحديث طلب '+id,kind:'orders',account:'Axel',is_read:false});
test('single-order notification opens the full order inside its exact account',async()=>{
 globalThis.location=dom.window.location;
 globalThis.fetch=async path=>({ok:true,json:async()=>String(path).includes('/target')?{page:'orders',workspaceId:'workspace',accountId:'axel-id',orderId:'EXACT-ORDER'}:{ok:true}});
 const env=setup(async()=>({rows:[fixture(92)],unread:1,latestId:92,newUnread:0}));
 await env.center.mount(env.root);env.root.querySelector('.notice-entry').click();await tick();await tick();
 assert.match(location.hash,/^#order\?/);const params=new URLSearchParams(location.hash.split('?')[1]);assert.equal(params.get('orderId'),'EXACT-ORDER');assert.equal(params.get('account'),'axel-id');assert.equal(params.get('workspace'),'workspace');
 env.center.stop();delete globalThis.location;
});
function setup(request){
 document.querySelector('main').innerHTML='<div id="notices"></div>';localStorage.clear();
 const ctx={user:{id:1},workspace:{id:'workspace',name:'AXEL'},account:null},messages=[],sound={enabled:true,ready:true,plays:0,play(){this.plays++;return true;},async unlock(){this.ready=true;return true;},setEnabled(value){this.enabled=value;},async test(){return true;},dispose(){}};
 const center=createNotificationCenter({getContext:()=>ctx,request,notify:(...args)=>messages.push(args),makeSound:()=>sound,intervalMs:0});
 return {root:document.querySelector('#notices'),ctx,messages,sound,center};
}
test('existing unread notifications appear immediately in the bell menu without historical sounds',async()=>{
 let read=false;const calls=[];
 const env=setup(async(path,body)=>{calls.push([path,body]);if(body){read=true;return {ok:true};}return {rows:[{...fixture(7),is_read:read}],unread:read?2:3,latestId:7,newUnread:0,newestUnread:null};});
 await env.center.mount(env.root);assert.equal(env.root.querySelector('[data-notice-badge]').textContent,'3');assert.equal(env.messages.length,0);assert.equal(env.sound.plays,0);
 env.root.querySelector('[data-notice-bell]').click();await env.center.refresh();assert.equal(env.root.querySelector('[data-notice-panel]').hidden,false);assert.match(env.root.querySelector('[data-notice-list]').textContent,/تحديث طلب 7/);
 env.root.querySelector('[data-notice-read]').click();await tick();assert.equal(calls.find(([,body])=>body)?.[1].id,7);assert.equal(env.root.querySelector('[data-notice-badge]').textContent,'2');
 document.querySelector('#outside').dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));assert.equal(env.root.querySelector('[data-notice-panel]').hidden,true);env.center.stop();
});
test('the first new notification after an empty inbox alerts once and survives layout remounts',async()=>{
 let newest=0;
 const env=setup(async path=>{const since=Number(new URL(path,'https://test').searchParams.get('since'));return {rows:newest?[fixture(newest)]:[],unread:newest,latestId:newest,newUnread:newest>since?1:0,newestUnread:newest>since?fixture(newest):null};});
 await env.center.mount(env.root);newest=1;await env.center.refresh();assert.equal(env.messages.length,1);assert.equal(env.sound.plays,1);
 await env.center.refresh();await env.center.mount(env.root);assert.equal(env.messages.length,1);assert.equal(env.sound.plays,1);
 env.center.stop();
});
test('scope changes ignore stale responses, baseline the new account and display recoverable failures',async()=>{
 let resolveOld;let slow=false,fail=false;
 const env=setup(path=>{if(fail)throw Error('offline');const account=new URL(path,'https://test').searchParams.get('account');if(slow&&account==='all')return new Promise(resolve=>resolveOld=resolve);return Promise.resolve({rows:[fixture(account==='all'?1:20)],unread:account==='all'?1:2,latestId:account==='all'?1:20,newUnread:0,newestUnread:null});});
 await env.center.mount(env.root);slow=true;const old=env.center.refresh(true);await tick();env.ctx.account={id:'novena',name:'Novena'};await env.center.mount(env.root);
 resolveOld({rows:[fixture(999)],unread:999,latestId:999,newUnread:1,newestUnread:fixture(999)});await old;
 assert.equal(env.root.querySelector('[data-notice-badge]').textContent,'2');assert.equal(env.messages.length,0);
 fail=true;await env.center.refresh(true);assert.equal(env.root.querySelector('[data-notice-error]').hidden,false);fail=false;await env.center.refresh(true);assert.equal(env.root.querySelector('[data-notice-error]').hidden,true);env.center.stop();
});
test('sound unlocks through resume, generates a short tone, persists mute and supports an explicit preview',async()=>{
 const starts=[];let resumed=0;const context={state:'suspended',currentTime:1,destination:{},async resume(){this.state='running';resumed++;},async close(){this.state='closed';},createOscillator(){return {frequency:{setValueAtTime(){}},connect(){},disconnect(){},start(t){starts.push(t);},stop(){}};},createGain(){return {gain:{setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};}};
 const sound=createNotificationSound({storage:localStorage,key:'sound-test',audioFactory:()=>context});assert.equal(sound.play(),false);await sound.unlock();assert.equal(resumed,1);assert.equal(sound.play(),true);assert.equal(starts.length,2);
 sound.setEnabled(false);assert.equal(localStorage.getItem('sound-test'),'0');assert.equal(sound.play(),false);assert.equal(await sound.test(),true);assert.equal(starts.length,4);sound.dispose();
});

