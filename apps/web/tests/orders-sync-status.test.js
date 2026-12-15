import{test}from'node:test';import assert from'node:assert/strict';import{JSDOM}from'jsdom';
const dom=new JSDOM('',{url:'https://test/'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location});
const {state}=await import('../src/core.js');const {ordersSyncStatus}=await import('../src/components/orders-sync-status.js');
test('direct order status distinguishes checkpoint from attempt and links scoped review',()=>{
 state.workspace={id:'W'};state.account=null;
 const html=ordersSyncStatus({heartbeat:new Date().toISOString(),accounts:[{id:'A',name:'Axel',status:'review',last_attempt:'2026-11-15T10:00:00Z',last_success:null,cursor_at:null,review_count:2,error:'<bad>'}]});
 document.body.innerHTML=html;assert.match(document.body.textContent,/لم تكتمل بعد/);assert.match(document.body.textContent,/جاري القراءة الأولى/);assert.equal(document.querySelector('bad'),null);const params=new URLSearchParams(document.querySelector('a').hash.split('?')[1]);assert.equal(params.get('account'),'A');assert.equal(params.get('workspace'),'W');assert.equal(JSON.parse(params.get('filters')).rules[0].value,'مطابقة Orders API تحتاج مراجعة');dom.window.close();
});
