import {api,dateTime,esc,fmt,toast} from '../core.js';
import {icon} from '../navigation.js';
import {createNotificationSound} from './notification-sound.js';
import {openNotification} from './notification-navigation.js';
import {sourceLabels as kinds} from './display-labels.js';
const contextKey=c=>c?.user&&c?.workspace?[c.user.id,c.workspace.id,c.account?.id||'all'].join(':'):'';
export function createNotificationCenter({getContext,request=(path,body)=>api(path,body,false,{signal:AbortSignal.timeout(12000)}),notify=toast,makeSound=createNotificationSound,storage=localStorage,intervalMs=10000}={}){
 let root=null,activeKey='',current=null,sound=null,soundUser=null,items=[],unread=0,latest=0,cursor=0,initialized=false,unreadOnly=false,error='',busy=null,sequence=0,timer=null,flashTimer=null,removeListeners=()=>{},stopped=false;
 const $=s=>root?.querySelector(s);
 const matches=(key,token)=>!stopped&&key===activeKey&&key===contextKey(getContext())&&token===sequence;
 function path(context,endpoint,extra={}){return endpoint+'?'+new URLSearchParams({workspace:context.workspace.id,account:context.account?.id||'all',...extra});}
 function schedule(){clearTimeout(timer);if(intervalMs>0&&!stopped&&activeKey)timer=setTimeout(()=>refresh(),intervalMs);}
 function close(focus=false){if(!$('[data-notice-panel]'))return;$('[data-notice-panel]').hidden=true;$('[data-notice-bell]').setAttribute('aria-expanded','false');if(focus)$('[data-notice-bell]').focus();}
 function paintSound(){if(!root||!sound)return;const button=$('[data-notice-sound]');button.textContent=sound.enabled&&sound.ready?'كتم الصوت':'تفعيل الصوت';button.setAttribute('aria-pressed',String(sound.enabled&&sound.ready));$('[data-notice-sound-hint]').textContent=!sound.enabled?'الصوت مكتوم':sound.ready?'الصوت مفعّل للإشعارات الجديدة':'الصوت يتفعّل بعد أول نقرة في الصفحة';}
 function paint(){
  if(!root?.isConnected)return;
  const bell=$('[data-notice-bell]'),badge=$('[data-notice-badge]');bell.setAttribute('aria-label','الإشعارات، '+unread+' غير مقروء');bell.classList.toggle('notice-has-unread',unread>0);badge.textContent=unread>99?'99+':String(unread);badge.hidden=!unread;
  const sidebar=document.querySelector('#notification-count');if(sidebar){sidebar.textContent=String(unread);sidebar.classList.toggle('d-none',!unread);}
  $('[data-notice-count]').textContent=fmt(unread)+' غير مقروء';$('[data-notice-scope]').textContent=current?.account?.name||current?.workspace?.name||'';
  $('[data-notice-error]').hidden=!error;$('[data-notice-error-text]').textContent=error?'تعذّر تحديث الإشعارات. اضغط إعادة المحاولة.':'';
  $('[data-notice-all]').disabled=!unread;$('[data-notice-all]').hidden=!unread;
  root.querySelectorAll('[data-notice-tab]').forEach(b=>{const selected=(b.dataset.noticeTab==='unread')===unreadOnly;b.classList.toggle('is-active',selected);b.setAttribute('aria-pressed',String(selected));});
  const focusId=document.activeElement?.dataset?.noticeRead;
  $('[data-notice-list]').innerHTML=!initialized&&!error?'<div class="notice-empty">جاري تحميل الإشعارات…</div>':!items.length?'<div class="notice-empty">'+(unreadOnly?'لا توجد إشعارات غير مقروءة':'لا توجد إشعارات في النطاق المختار')+'</div>':items.map(n=>`<article class="notice-entry ${n.is_read?'':'is-unread'}"><span class="notice-kind ${n.kind==='sync-error'?'is-error':''}">${icon(n.kind==='sync-error'?'alert':'bell')}</span><div class="notice-entry-content"><p>${esc(n.title)}</p><div><span>${esc(n.account||current.workspace.name)}</span><span>${esc(kinds[n.kind]||n.kind)}</span></div><time datetime="${esc(n.at)}">${esc(dateTime(n.at))}</time></div>${!n.is_read?`<button type="button" class="notice-read" data-notice-read="${n.id}" aria-label="تعليم الإشعار ${n.id} كمقروء">قراءة</button>`:'<span class="notice-read-done" aria-label="مقروء">✓</span>'}</article>`).join('');
  root.querySelectorAll('.notice-entry').forEach((entry,index)=>{entry.tabIndex=0;entry.setAttribute('role','link');entry.setAttribute('aria-label','فتح تفاصيل الإشعار');const open=async()=>{try{await openNotification(items[index].id,current);close();}catch(e){notify(e.message,true);}};entry.onclick=()=>void open();entry.onkeydown=e=>{if(e.target===entry&&['Enter',' '].includes(e.key)){e.preventDefault();void open();}};});
  root.querySelectorAll('[data-notice-read]').forEach(b=>b.onclick=e=>{e.stopPropagation();void markRead(+b.dataset.noticeRead);});
  if(focusId)$(`[data-notice-read="${focusId}"]`)?.focus({preventScroll:true});
  paintSound();document.dispatchEvent(new CustomEvent('axel:notifications-count',{detail:{unread,scope:activeKey}}));
 }
 function announce(data,previous){
  if(!data.newUnread||!data.newestUnread||data.newestUnread.id<=previous)return;
  const key='axel.notice.alert:'+activeKey;let seen=0;try{seen=Number(storage.getItem(key)||0);}catch{}
  if(seen>=data.newestUnread.id)return;try{storage.setItem(key,String(data.newestUnread.id));}catch{}
  notify(data.newestUnread.title+(data.newUnread>1?' · '+fmt(data.newUnread)+' إشعارات جديدة':''));sound?.play();
  root?.classList.add('notice-flash');clearTimeout(flashTimer);flashTimer=setTimeout(()=>root?.classList.remove('notice-flash'),1800);
 }
 function refresh(force=false){
  if(stopped||!activeKey||!root?.isConnected||current.user.pending)return Promise.resolve(null);
  if(busy&&!force)return busy;
  clearTimeout(timer);const key=activeKey,context=current,token=++sequence,previous=cursor;
  const task=(async()=>{await Promise.resolve();try{
   const data=await request(path(context,'/api/notifications',{limit:10,unreadOnly:unreadOnly?'1':'0',since:initialized?cursor:0}));
   if(!matches(key,token))return null;
   items=data.rows;unread=data.unread;latest=data.latestId;error='';if(initialized)announce(data,previous);cursor=Math.max(cursor,data.latestId);initialized=true;paint();return data;
  }catch(e){if(matches(key,token)){error=e.message||'تعذّر الاتصال';paint();}return null;
  }finally{if(busy===task)busy=null;if(matches(key,token))schedule();}})();
  busy=task;return task;
 }
 async function markRead(id,all=false){
  const context=current,key=activeKey;
  try{await request(path(context,'/api/notifications/read'),all?{all:true,id}:{id});if(key!==activeKey)return;await refresh(true);document.dispatchEvent(new CustomEvent('axel:notifications-updated',{detail:{scope:key}}));}
  catch(e){if(key===activeKey){error=e.message;paint();notify('تعذّر حفظ حالة الإشعار؛ حاول مرة أخرى',true);}}
 }
 function mount(element){
  removeListeners();clearTimeout(timer);stopped=false;root=element;current=getContext();const next=contextKey(current);
  if(next!==activeKey){activeKey=next;items=[];unread=latest=cursor=0;initialized=false;unreadOnly=false;error='';++sequence;busy=null;}
  if(!next)return Promise.resolve(null);
  if(soundUser!==current.user.id){sound?.dispose();soundUser=current.user.id;sound=makeSound({storage,key:'axel.notice.sound:'+soundUser});}
  root.classList.add('notification-center');root.innerHTML=`<button type="button" class="btn btn-icon notice-bell" data-notice-bell aria-label="الإشعارات" aria-haspopup="dialog" aria-expanded="false" aria-controls="notice-panel">${icon('bell')}<span class="notice-badge" data-notice-badge hidden></span></button><section class="notice-dropdown" data-notice-panel id="notice-panel" role="dialog" aria-label="آخر الإشعارات" hidden><header class="notice-header"><div><h3>الإشعارات <span data-notice-count></span></h3><p data-notice-scope></p></div><button type="button" class="btn btn-icon btn-sm" data-notice-close aria-label="إغلاق الإشعارات">×</button></header><div class="notice-tools"><div class="notice-tabs"><button type="button" data-notice-tab="all">الكل</button><button type="button" data-notice-tab="unread">غير المقروء</button></div><button type="button" data-notice-all>قراءة الكل</button></div><div class="notice-error" data-notice-error hidden><span data-notice-error-text></span><button type="button" data-notice-retry>إعادة المحاولة</button></div><div class="notice-list" data-notice-list></div><div class="notice-sound"><div class="d-flex gap-2"><button type="button" class="btn btn-sm" data-notice-sound>تفعيل الصوت</button><button type="button" class="btn btn-sm" data-notice-test>تجربة الصوت</button></div><small data-notice-sound-hint></small></div><footer class="notice-footer"><a href="#notifications" data-notice-view-all>عرض كل الإشعارات ←</a><span>تحديث كل 10 ثوانٍ</span></footer></section>`;
  $('[data-notice-bell]').onclick=()=>{const panel=$('[data-notice-panel]');if(!panel.hidden)return close();panel.hidden=false;$('[data-notice-bell]').setAttribute('aria-expanded','true');void refresh(true);};
  $('[data-notice-close]').onclick=()=>close(true);$('[data-notice-view-all]').onclick=()=>close();$('[data-notice-retry]').onclick=()=>refresh(true);
  root.querySelectorAll('[data-notice-tab]').forEach(b=>b.onclick=()=>{unreadOnly=b.dataset.noticeTab==='unread';void refresh(true);paint();});
  $('[data-notice-all]').onclick=()=>markRead(latest,true);
  $('[data-notice-sound]').onclick=async()=>{if(sound.enabled&&sound.ready)sound.setEnabled(false);else{sound.setEnabled(true);await sound.unlock();sound.play();}paintSound();};
  $('[data-notice-test]').onclick=async()=>{const played=await sound.test();paintSound();notify(played?'تم تشغيل صوت تجريبي':'تعذّر تشغيل الصوت؛ راجع كتم الصوت في المتصفح',!played);};
  const outside=e=>{if(root&&!root.contains(e.target))close();};
  const keyboard=e=>{if(e.key==='Escape'&&$('[data-notice-panel]')&&!$('[data-notice-panel]').hidden)close(true);};
  const gesture=event=>{if(event.target?.closest?.('[data-notice-sound],[data-notice-test]'))return;if(sound?.enabled&&!sound.ready)void sound.unlock().then(paintSound);};
  const changed=()=>refresh(true);const online=()=>refresh(true);
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',keyboard);document.addEventListener('pointerdown',gesture,{capture:true});document.addEventListener('keydown',gesture,{capture:true});document.addEventListener('axel:notifications-read',changed);window.addEventListener('online',online);
  removeListeners=()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keyboard);document.removeEventListener('pointerdown',gesture,{capture:true});document.removeEventListener('keydown',gesture,{capture:true});document.removeEventListener('axel:notifications-read',changed);window.removeEventListener('online',online);};
  paint();return refresh(true);
 }
 function stop(){stopped=true;++sequence;removeListeners();clearTimeout(timer);clearTimeout(flashTimer);sound?.dispose();sound=null;soundUser=null;root=null;activeKey='';busy=null;}
 return {mount,refresh,stop};
}
