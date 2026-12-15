import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main><div id="toast"></div>',{url:'https://axel.test/#integrations'});
for(const key of ['window','document','localStorage','location','Event','CustomEvent','FormData'])globalThis[key]=dom.window[key];
const {state}=await import('../src/core.js');
const {integrations}=await import('../src/pages/integrations.js');
const {createDraftGuard}=await import('../src/components/draft-guard.js');
const settle=async()=>{await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));};
after(()=>dom.window.close());
function setup({configured=true,account=null}={}){
 state.user={id:1,role:'owner'};state.workspace={id:'w',name:'AXEL',accounts:[]};state.account=account;state.page='integrations';location.hash='#integrations';
 const calls=[],google={configured,enabled:false,projectId:'test-project-123',email:configured?'reader@example.test':'',sheetId:'test_sheet_123',tab:'Master sheet 1.0'};
 globalThis.fetch=async(url,options)=>{const path=String(url).split('?')[0],body=options.body?JSON.parse(options.body):undefined;calls.push({path,body});let data;
  if(path==='/api/admin')data={google,amazon:[{id:'a',name:'Axel',ready:true,hasClientId:true,hasClientSecret:true,hasRefreshToken:true}]};
  else if(path==='/api/sheets/status')data={rows:0};
  else if(path==='/api/admin/google'){Object.assign(google,{configured:true,email:'reader@example.test',projectId:body.projectId,enabled:body.enabled});data={ok:true,google};}
  else if(path==='/api/admin/google/test')data={message:'read test passed'};
  else throw Error('Unexpected endpoint: '+path);
  return {ok:true,json:async()=>data};
 };
 return {root:document.querySelector('main'),calls};
}
test('paused credentials can be tested; section switches and saving Google preserve Amazon draft',async()=>{
 const {root,calls}=setup();await integrations(root);const guard=createDraftGuard();guard.watch(root);
 try{
  assert.equal(root.querySelector('[data-google-test]').disabled,false);assert.equal(root.querySelector('[data-google-sync]').disabled,true);
  root.querySelector('[data-google-test]').click();await settle();assert.match(root.querySelector('[data-google-result]').textContent,/passed/);
  root.querySelector('[data-integration-tab="amazon"]').click();const amazon=root.querySelector('.amazon-form');amazon.elements.clientSecret.value='synthetic-draft';amazon.elements.clientSecret.dispatchEvent(new Event('input',{bubbles:true}));
  root.querySelector('[data-integration-tab="google"]').click();const form=root.querySelector('#google-form');form.elements.tab.value='Changed tab';form.elements.tab.dispatchEvent(new Event('input',{bubbles:true}));assert.equal(root.querySelector('[data-google-test]').disabled,true);
  form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await settle();
  assert.equal(calls.find(c=>c.path==='/api/admin/google').body.enabled,false);assert.equal(amazon.elements.clientSecret.value,'synthetic-draft');assert.equal(guard.isDirty(),true);assert.equal(root.querySelector('[data-google-test]').disabled,false);
  assert.equal(localStorage.length,0);
 }finally{guard.dispose();}
});
test('JSON upload fills project metadata, invalid replacement blocks save, successful save clears secret',async()=>{
 const {root,calls}=setup({configured:false});await integrations(root);const form=root.querySelector('#google-form'),input=root.querySelector('#google-key-file');
 const json=JSON.stringify({type:'service_account',project_id:'file-project-123',client_email:'reader@example.test',private_key:'synthetic-test-key'});
 const upload=async text=>{Object.defineProperty(input,'files',{configurable:true,value:[{size:text.length,text:async()=>text}]});await input.onchange();};
 await upload(json);assert.equal(form.elements.projectId.value,'file-project-123');assert.equal(form.elements.serviceAccount.value,json);assert.equal(root.textContent.includes('synthetic-test-key'),false);
 await upload('{invalid');assert.equal(form.querySelector('[type=submit]').disabled,true);form.dispatchEvent(new Event('submit',{cancelable:true}));await settle();assert.equal(calls.some(c=>c.path==='/api/admin/google'),false);
 await upload(json);assert.equal(form.querySelector('[type=submit]').disabled,false);form.dispatchEvent(new Event('submit',{cancelable:true}));await settle();
 assert.equal(form.elements.serviceAccount.value,'');assert.equal(calls.find(c=>c.path==='/api/admin/google').body.serviceAccount,json);assert.equal(localStorage.length,0);
});
test('account scope shows workspace-wide settings link instead of editable Google form',async()=>{
 const {root}=setup({account:{id:'a',name:'Axel'}});await integrations(root);assert.equal(root.querySelector('#google-form'),null);
 const link=[...root.querySelectorAll('a')].find(a=>a.textContent.includes('إدارة الربط'));assert.match(link.getAttribute('href'),/account=all/);assert.match(link.getAttribute('href'),/section=google/);
});
