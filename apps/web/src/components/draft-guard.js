// In-memory only. Never serialize credentials or business forms to browser storage.
const protectedForms='#entry-form,.amazon-form,#google-form,#add-account,#add-workspace,#rename-workspace,#add-user,#password-form,#upload-form,[data-event-form],[data-protect-draft],[contenteditable="true"]';
function signature(form){if(!form.elements)return form.textContent;return JSON.stringify([...form.elements].filter(el=>el.name&&!['submit','button'].includes(el.type)).map(el=>[el.name,el.type==='file'?[...el.files].map(f=>[f.name,f.size,f.lastModified]):['checkbox','radio'].includes(el.type)?el.checked:el.value]));}
export function createDraftGuard({document:doc=globalThis.document,window:win=globalThis.window}={}){
 const records=new Map();let dialog=null,resolveDialog=null;
 const track=form=>{if(form?.matches(protectedForms)&&!records.has(form))records.set(form,{baseline:signature(form),saving:false});};
 function watch(root){records.forEach((_,form)=>{if(!form.isConnected)records.delete(form);});root.querySelectorAll(protectedForms).forEach(track);}
 const focus=event=>track(event.target.closest?.('form,[contenteditable="true"]'));
 const saving=event=>{track(event.target);const record=records.get(event.target);if(record)record.saving=true;};
 const saved=event=>{const record=records.get(event.target);if(record){record.saving=false;record.baseline=signature(event.target);}};
 const failed=event=>{const record=records.get(event.target);if(record)record.saving=false;};
 const changed=()=>[...records].filter(([form,r])=>form.isConnected&&(r.saving||signature(form)!==r.baseline));
 function clear(){records.clear();}
 function allow(){
  const dirty=changed();if(!dirty.length)return Promise.resolve(true);
  if(resolveDialog)return Promise.resolve(false);
  const pending=dirty.some(([,record])=>record.saving);
  dialog=doc.createElement('dialog');dialog.className='draft-dialog';dialog.setAttribute('aria-labelledby','draft-dialog-title');dialog.innerHTML=`<div class="card-body"><h2 id="draft-dialog-title">${pending?'الحفظ ما زال جاريًا':'عندك تغييرات لم تُحفظ'}</h2><p>${pending?'انتظر نتيجة الحفظ قبل تغيير الحساب أو الصفحة.':'ارجع للنموذج واحفظه، أو غادر وتجاهل التعديلات. لن تُنقل المدخلات إلى حساب آخر.'}</p><div class="d-flex gap-2"><button type="button" class="btn btn-primary" data-draft-stay>العودة للنموذج</button>${pending?'':'<button type="button" class="btn btn-outline-danger" data-draft-leave>تجاهل ومغادرة</button>'}</div></div>`;
  const previous=doc.activeElement;doc.body.append(dialog);
  const finish=value=>{const resolve=resolveDialog;resolveDialog=null;if(dialog){if(typeof dialog.close==='function'&&dialog.open)dialog.close();dialog.remove();dialog=null;}if(value)clear();else if(previous?.isConnected)previous.focus();resolve?.(value);};
  const promise=new Promise(resolve=>resolveDialog=resolve);dialog.querySelector('[data-draft-stay]').onclick=()=>finish(false);dialog.querySelector('[data-draft-leave]')?.addEventListener('click',()=>finish(true));dialog.oncancel=event=>{event.preventDefault();finish(false);};dialog.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();finish(false);}};
  if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');dialog.querySelector('[data-draft-stay]').focus();return promise;
 }
 const unload=event=>{if(changed().length){event.preventDefault();event.returnValue='';}};
 doc.addEventListener('focusin',focus);doc.addEventListener('axel:form-saving',saving);doc.addEventListener('axel:form-saved',saved);doc.addEventListener('axel:form-failed',failed);win.addEventListener('beforeunload',unload);
 return {watch,allow,clear,isDirty:()=>changed().length>0,dispose(){doc.removeEventListener('focusin',focus);doc.removeEventListener('axel:form-saving',saving);doc.removeEventListener('axel:form-saved',saved);doc.removeEventListener('axel:form-failed',failed);win.removeEventListener('beforeunload',unload);resolveDialog?.(false);dialog?.remove();clear();}};
}
