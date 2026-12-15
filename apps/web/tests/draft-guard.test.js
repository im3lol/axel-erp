import{test,after}from'node:test';import assert from'node:assert/strict';import{JSDOM}from'jsdom';import{createDraftGuard}from'../src/components/draft-guard.js';
const dom=new JSDOM('<main><form data-protect-draft><input name="sku"><input name="secret" type="password"><button type="submit">Save</button></form></main>',{url:'https://draft.test'}),doc=dom.window.document;
after(()=>dom.window.close());
test('dirty forms stay intact when leaving is cancelled; explicit discard releases navigation without browser storage',async()=>{
 const guard=createDraftGuard({document:doc,window:dom.window}),form=doc.querySelector('form');guard.watch(doc);form.elements.secret.value='private-test-value';assert.equal(guard.isDirty(),true);
 const stay=guard.allow();assert.equal(doc.querySelector('.draft-dialog').open,true);doc.querySelector('[data-draft-stay]').click();assert.equal(await stay,false);assert.equal(form.elements.secret.value,'private-test-value');assert.equal(dom.window.localStorage.length,0);assert.equal(dom.window.sessionStorage.length,0);
 const leave=guard.allow();doc.querySelector('[data-draft-leave]').click();assert.equal(await leave,true);assert.equal(guard.isDirty(),false);guard.dispose();
});
test('failed saves retain dirty state and active saves prevent discarding until their result',async()=>{
 const guard=createDraftGuard({document:doc,window:dom.window}),form=doc.querySelector('form');guard.watch(doc);form.elements.sku.value='changed';
 const event=type=>form.dispatchEvent(new dom.window.CustomEvent(type,{bubbles:true}));event('axel:form-saving');const pending=guard.allow();assert.equal(doc.querySelector('[data-draft-leave]'),null);doc.querySelector('[data-draft-stay]').click();assert.equal(await pending,false);event('axel:form-failed');assert.equal(guard.isDirty(),true);
 const unload=new dom.window.Event('beforeunload',{cancelable:true});dom.window.dispatchEvent(unload);assert.equal(unload.defaultPrevented,true);event('axel:form-saved');assert.equal(guard.isDirty(),false);guard.dispose();
});
