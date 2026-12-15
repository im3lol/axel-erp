import {test} from 'node:test';import assert from 'node:assert/strict';
globalThis.localStorage={getItem:()=>null};const {api,state}=await import('../src/core.js');
test('HTML gateway failures are reported as service availability errors without retrying writes',async()=>{
 for(const status of [502,503,504]){let calls=0;globalThis.fetch=async()=>{calls++;return{ok:false,status,json:async()=>{throw new SyntaxError('HTML response');}};};await assert.rejects(api('/api/save',{value:1},false),e=>e.status===status&&/خدمة البيانات|وقتًا أطول/.test(e.message));assert.equal(calls,1);}
});
test('API JSON errors and success retain their meaning; malformed success is explicit',async()=>{
 globalThis.fetch=async()=>({ok:false,status:409,json:async()=>({error:'تغيّر مرجع التكلفة'})});await assert.rejects(api('/api/test',undefined,false),/تغيّر مرجع التكلفة/);
 globalThis.fetch=async()=>({ok:true,status:200,json:async()=>({rows:[]})});assert.deepEqual(await api('/api/test',undefined,false),{rows:[]});
 globalThis.fetch=async()=>({ok:true,status:200,json:async()=>{throw Error();}});await assert.rejects(api('/api/test',undefined,false),/رد غير صالح/);
});
test('network failures are readable, cancellation is preserved, and HTML 401 still expires the session',async()=>{
 globalThis.fetch=async()=>{throw new TypeError('Failed to fetch');};await assert.rejects(api('/api/test',undefined,false),/اتصال الشبكة/);
 const abort=Object.assign(Error('cancelled'),{name:'AbortError'});globalThis.fetch=async()=>{throw abort;};await assert.rejects(api('/api/test',undefined,false),e=>e===abort);
 let reloads=0;globalThis.location={reload(){reloads++;}};state.user={id:1};globalThis.fetch=async()=>({ok:false,status:401,json:async()=>{throw Error();}});await assert.rejects(api('/api/test',undefined,false));assert.equal(state.user,null);assert.equal(reloads,1);
});
