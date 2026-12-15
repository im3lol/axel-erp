import {api,esc,field,bindForm,toast,card,state,empty} from '../core.js';
import{routeParams}from'../components/links.js';
import {mountGoogleConnection} from '../components/google-connection.js';
import{ordersSyncStatus}from'../components/orders-sync-status.js';
import {amazonEvents} from './amazon-events.js';

export async function integrations(root){
 const data=await api('/api/admin');
 const sections=[['google','Google Sheets'],['amazon','حسابات Amazon'],['events','أحداث Amazon'],['backup','النسخ الاحتياطية']];
 root.innerHTML=`<section class="integration-hub"><div><h2>إعدادات الربط</h2><p>Google Sheets وحسابات Amazon والأحداث والنسخ الاحتياطية في مكان واحد · ${esc(state.workspace.name)}</p></div></section><div class="integration-tabs" role="tablist" aria-label="أقسام إعدادات الربط">${sections.map(([id,label])=>`<button type="button" id="integration-tab-${id}" data-integration-tab="${id}" role="tab" aria-controls="integration-panel-${id}" aria-selected="false" tabindex="-1">${label}</button>`).join('')}</div>${sections.map(([id,label])=>`<section id="integration-panel-${id}" data-integration-panel="${id}" role="tabpanel" aria-labelledby="integration-tab-${id}" tabindex="0" hidden></section>`).join('')}`;
 const pane=id=>root.querySelector('[data-integration-panel="'+id+'"]');
 mountGoogleConnection(pane('google'),data.google);
 pane('amazon').innerHTML=ordersSyncStatus(data.directOrders)+'<p class="help-text">المفاتيح محفوظة مشفّرة. الحقل الفارغ يحتفظ بالقيمة المحفوظة للحساب.</p>'+data.amazon.map((account,index)=>`<details class="integration-details" ${account.ready&&!state.account?'':'open'}><summary>${esc(account.name)} · <span data-amazon-summary="${index}">${account.ready?'الربط محفوظ':'يحتاج إعداد'}</span></summary><form class="amazon-form" id="amazon-${index}" data-id="${esc(account.id)}">${[['clientId','Client identifier','hasClientId'],['clientSecret','Client secret','hasClientSecret'],['refreshToken','Refresh token','hasRefreshToken']].map(([key,label,has])=>field(key,label,'password','','autocomplete="off" placeholder="'+(account[has]?'محفوظ — اتركه فارغًا للاحتفاظ به':label)+'"')).join('')}<div class="d-flex gap-2 flex-wrap"><button type="submit" class="btn btn-primary">حفظ الربط</button><button type="button" class="btn" data-test="${esc(account.id)}">اختبار الاتصال</button><button type="button" class="btn btn-outline-danger" data-disconnect="${esc(account.id)}">فصل الربط</button></div><p data-amazon-result role="status" class="help-text mt-3"></p></form></details>`).join('');
 if(!data.amazon.length)pane('amazon').innerHTML=empty('أضف حسابًا من صفحة الورك سبيس');
 pane('backup').innerHTML=card('النسخ الاحتياطية','<p class="help-text">نسخة PostgreSQL مع مفتاح التشفير في volume مستقل. النسخ الدورية يومية، مع الاحتفاظ بآخر 14 يومًا.</p><button type="button" class="btn btn-outline-primary" data-backup>إنشاء نسخة احتياطية الآن</button><p data-backup-result role="status" class="help-text mt-3"></p>');
 root.querySelectorAll('.amazon-form').forEach((form,index)=>{
  bindForm('#'+form.id,async body=>{await api('/api/admin/amazon',{...body,accountId:form.dataset.id});form.querySelectorAll('input').forEach(input=>{input.value='';input.placeholder='محفوظ — اتركه فارغًا للاحتفاظ به';});root.querySelector('[data-amazon-summary="'+index+'"]').textContent='الربط محفوظ';form.querySelector('[data-amazon-result]').textContent='تم حفظ المفاتيح مشفّرة.';});
  const result=form.querySelector('[data-amazon-result]');
  form.querySelector('[data-test]').onclick=event=>action(event.target,result,async()=>{const response=await api('/api/admin/amazon/test',{accountId:form.dataset.id});return response.message;});
  form.querySelector('[data-disconnect]').onclick=event=>{if(!window.confirm('فصل ربط Amazon لهذا الحساب؟ ستبقى البيانات المحفوظة.'))return;return action(event.target,result,async()=>{await api('/api/admin/amazon',{accountId:form.dataset.id,disconnect:true});root.querySelector('[data-amazon-summary="'+index+'"]').textContent='يحتاج إعداد';return 'تم فصل الربط. البيانات الحالية محفوظة.';});};
 });
 root.querySelector('[data-backup]').onclick=event=>action(event.target,root.querySelector('[data-backup-result]'),async()=>{await api('/api/admin/backup',{});return 'تمت إضافة النسخة الاحتياطية إلى قائمة المهام.';});
 let eventsLoaded=false;
 async function show(id,focus=false){
  if(!sections.some(([key])=>key===id))id='google';
  for(const [key]of sections){const active=key===id,button=root.querySelector('[data-integration-tab="'+key+'"]');button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;pane(key).hidden=!active;if(active&&focus)button.focus();}
  // Keep forms mounted so switching integration sections never discards another draft.
  if(id==='events'&&!eventsLoaded){eventsLoaded=true;pane(id).innerHTML='<p role="status">جاري تحميل إعدادات الأحداث…</p>';try{await amazonEvents(pane(id));}catch(error){eventsLoaded=false;pane(id).innerHTML='<p role="alert">'+esc(error.message)+'</p><button class="btn" data-events-retry>إعادة المحاولة</button>';pane(id).querySelector('[data-events-retry]').onclick=()=>show('events');}}
 }
 root.querySelectorAll('[data-integration-tab]').forEach((button,index)=>{button.onclick=()=>show(button.dataset.integrationTab);button.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?sections.length-1:(index+(event.key==='ArrowLeft'?1:-1)+sections.length)%sections.length;void show(sections[next][0],true);};});
 const section=state.page==='amazon-events'?'events':routeParams().get('section')||'google';await show(section);
}
async function action(button,result,fn){button.disabled=true;result.setAttribute('role','status');result.textContent='جاري التنفيذ…';try{result.textContent=await fn();}catch(error){result.setAttribute('role','alert');result.textContent=error.message;toast(error.message,true);}finally{button.disabled=false;}}
