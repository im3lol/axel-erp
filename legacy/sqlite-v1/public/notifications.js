let notificationTimer;
let latestNotificationId = 0;
let notificationUserId = null;
let notificationsInitialized = false;
async function refreshNotificationBadge(showDesktop = false) {
  if(!me || me.pending)return;
  if(notificationUserId!==me.id){notificationUserId=me.id;latestNotificationId=0;notificationsInitialized=false;}
  const data=await api('GET','/api/notifications?after='+latestNotificationId);
  const badge=document.getElementById('notification-count');
  if(badge)badge.textContent=data.unread ? String(data.unread) : '';
  if(showDesktop && notificationsInitialized && globalThis.Notification?.permission==='granted') {
    for(const row of data.rows.slice(0,5)) new Notification(row.account ? row.account+' · '+row.title : row.title,{tag:'axel-'+row.id,body:'افتح مركز الإشعارات لمتابعة التفاصيل.'});
  }
  latestNotificationId=data.latestId;
  notificationsInitialized=true;
}
function startNotificationPolling() {
  if(notificationTimer)return;
  refreshNotificationBadge().catch(()=>{});
  notificationTimer=setInterval(()=>refreshNotificationBadge(true).catch(()=>{}),30000);
}
async function notificationsPage() {
  const data=await api('GET','/api/notifications');
  const status=await api('GET','/api/data-status');
  const note=h('div',{'aria-live':'polite'});
  return [h('h2',{},'الإشعارات والتحديثات'),note,
    h('section',{class:'panel'},h('p',{},'فحص تحديثات Amazon كل '+Math.round(status.pollIntervalMs/60000)+' دقائق، وتحديث مركز الإشعارات كل 30 ثانية أثناء فتح السيستم. تقارير Amazon قد تتأخر في التجهيز.'),
      h('div',{class:'admin-actions'},
        h('button',{onclick:async()=>{if(!globalThis.Notification)return note.replaceChildren(msg('المتصفح لا يدعم إشعارات سطح المكتب'));const permission=await Notification.requestPermission();note.replaceChildren(msg(permission==='granted'?'إشعارات المتصفح مفعّلة أثناء فتح السيستم':'لم يتم السماح بإشعارات المتصفح',permission==='granted'));}},'تفعيل إشعارات المتصفح'),
        h('button',{onclick:async()=>{await api('POST','/api/notifications/read',{all:true,id:data.latestId});route();}},'تعليم الكل كمقروء'),
        h('button',{onclick:()=>route()},'تحديث'))),
    ...status.accounts.map(a=>h('section',{class:'panel'},h('h3',{},a.account),
      h('p',{},'آخر تحديث دوري ناجح: '+(a.lastPoll ? new Date(a.lastPoll).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'}) : 'لم يكتمل بعد')),
      h('p',{},a.counts.map(r=>(KIND[r.kind] || r.kind)+': '+r.count).join(' · ') || 'السحب الأولي قيد التجهيز'),
      a.fees?.first && h('p',{},'التسويات المتاحة: '+a.fees.first.slice(0,10)+' إلى '+a.fees.last.slice(0,10)),a.lastError && msg(a.lastError),a.missingCosts>0 && msg(a.missingCosts+' سطر طلب بدون تكلفة معروفة. أكمل ربط شيت المنتجات لاعتماد الأرباح.'))),
    ...data.rows.map(row=>h('article',{class:'panel '+(row.is_read?'':'notification-unread')},
      h('h3',{},row.account ? row.account+' · '+row.title : row.title),
      h('p',{class:'count'},new Date(row.at).toLocaleString('ar-EG',{timeZone:'Africa/Cairo'})),
      row.detail.message && h('p',{},row.detail.message),
      !row.is_read && h('button',{onclick:async()=>{await api('POST','/api/notifications/read',{id:row.id});route();}},'تمت القراءة'))),
    !data.rows.length && h('p',{},'لا توجد إشعارات حتى الآن. ستظهر عند حفظ تحديثات جديدة من Amazon.')];
}
