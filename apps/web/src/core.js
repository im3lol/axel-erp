// Same floor as the server's DATA_FROM: nothing before it is shown (the data is kept).
export const DATA_FROM='2026-01-01';
// Lists that follow the period chosen at the top of the page.
export const PERIOD_LISTS=new Set(['orders','sales','returns','refunds','claims','warehouse-claims','losses','reimbursements','expenses','shipments','ledger','removals','unreimbursed','transactions']);
const storedFrom=localStorage.getItem('axel.from'),storedTo=localStorage.getItem('axel.to'),today=new Date().toISOString().slice(0,10);
const startFrom=[storedFrom||today.slice(0,8)+'01',DATA_FROM].sort()[1],startTo=[storedTo||today,startFrom].sort()[1];
export const state={user:null,workspaces:[],workspace:null,account:null,page:'overview',from:startFrom,to:startTo};
export const $=(selector,root=document)=>root.querySelector(selector);
export const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const fmt=value=>value==null?'غير مكتمل':typeof value==='number'?new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(value):esc(value);
export const dateTime=value=>new Intl.DateTimeFormat('ar-EG-u-nu-latn',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Cairo'}).format(new Date(value));
export function query(extra={}){const q=new URLSearchParams({workspace:state.workspace?.id||'',account:state.account?.id||'all',...(PERIOD_LISTS.has(state.page)?{pfrom:state.from,pto:state.to}:{}),...extra});return q.toString();}
export async function api(path,body,scoped=true,options={}){
 let response;
 try{response=await fetch(path+(scoped?(path.includes('?')?'&':'?')+query():''),{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:options.signal});}
 catch(error){if(error.name==='AbortError'||options.signal?.aborted)throw error;throw Error('تعذّر الاتصال بالسيرفر؛ تحقق من اتصال الشبكة وتشغيل النظام.');}
 // Never retry a write automatically: the server may have saved it already.
 const unavailable=[502,503].includes(response.status),timeout=response.status===504;
 const fallback=unavailable?'خدمة البيانات غير متاحة مؤقتًا أو ما زالت تبدأ؛ أعد المحاولة بعد لحظات.':timeout?'استغرق الخادم وقتًا أطول من المتوقع للرد؛ أعد المحاولة.':response.ok?'وصل رد غير صالح من الخادم؛ حدّث الصفحة وأعد المحاولة.':'تعذّر تنفيذ الطلب (HTTP '+response.status+')؛ أعد المحاولة.';
 if(response.status===401&&state.user){state.user=null;location.reload();}
 let data;try{data=await response.json();}catch{throw Object.assign(Error(fallback),{status:response.status});}
 if(!response.ok)throw Object.assign(Error(typeof data?.error==='string'?data.error:fallback),{status:response.status});
 return data;
}
export function toast(message,error=false){const el=$('#toast');el.textContent=message;el.className='toast-message '+(error?'toast-error':'');clearTimeout(el.timer);el.timer=setTimeout(()=>{el.className='';el.textContent='';},5500);}
export function formData(form){return Object.fromEntries(new FormData(form));}
export function bindForm(id,handler){const form=$(id);if(!form)return;form.onsubmit=async event=>{event.preventDefault();const button=$('[type=submit]',form);if(button)button.disabled=true;form.querySelector('[data-form-error]')?.remove();form.dispatchEvent(new CustomEvent('axel:form-saving',{bubbles:true}));try{await handler(formData(form),form);form.dispatchEvent(new CustomEvent('axel:form-saved',{bubbles:true}));}catch(e){form.dispatchEvent(new CustomEvent('axel:form-failed',{bubbles:true}));let error=form.querySelector('[data-form-error]');if(!error){error=document.createElement('p');error.dataset.formError='';error.className='alert alert-danger';error.setAttribute('role','alert');form.append(error);}error.textContent=e.message;toast(e.message,true);}finally{if(button)button.disabled=false;}};}
let fieldId=0;
export function field(name,label,type='text',value='',extra=''){const id='field-'+(++fieldId);return `<label class="form-label" for="${id}">${esc(label)}</label><input class="form-control mb-3" id="${id}" name="${name}" type="${type}" ${['date','number'].includes(type)?'lang="en"':''} value="${esc(value)}" ${extra}>`;}
export function accountOptions(){return `<option value="">اختر حساب Amazon</option>`+(state.account?[state.account]:state.workspace.accounts).map(a=>`<option value="${a.id}" ${state.account?'selected':''}>${esc(a.name)}</option>`).join('');}
export function empty(message='لا توجد بيانات في النطاق المختار'){return `<div class="empty"><div class="empty-img">◌</div><p class="empty-title">${esc(message)}</p><p class="empty-subtitle text-secondary">غيّر الحساب أو الفترة، أو افتح صفحة المزامنة لإضافة البيانات.</p></div>`;}
export function card(title,content,extra=''){return `<section class="card mb-3"><div class="card-header"><h3 class="card-title">${esc(title)}</h3>${extra}</div><div class="card-body">${content}</div></section>`;}


// Sheet-costs list filtered to ASINs whose sheet rows disagree on cost.
export const COST_CONFLICTS_HREF='#sheet-costs?filters='+encodeURIComponent(JSON.stringify({match:'all',rules:[{field:'costUsage',op:'contains',value:'مختلفة'}]}));
