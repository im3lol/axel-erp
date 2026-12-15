import{api,esc,fmt,state,query,empty,toast,dateTime}from'../core.js';
import{pendingPayments}from'../components/financial-readiness.js';
import{refundsCompanion}from'../components/refunds-companion.js';
import{routeParams as readRoute,pretty}from'../components/links.js';
import{titles}from'../navigation.js';
import{entry}from'./entry.js';
import{mountSmartFilter,readFilterState}from'../components/smart-filter.js';
import{renderCharts}from'../components/charts.js';
import{listPreferences,saveListPreferences}from'../components/list-preferences.js';
import{sourceStatus}from'../components/source-status.js';
import{newReturnToken,saveReturnState,readReturnState,orderHref}from'../components/order-navigation.js';
import{productHref}from'./product.js';
import{reportHref,scopedHref}from'../components/report-links.js';
import{reportSummary}from'../components/report-summary.js';
import{localizedColumns,valueLabel,statusTone}from'../components/display-labels.js';
import{mountProductCosts}from'../components/product-costs.js';
import{productDetails}from'../components/product-details.js';
import{readSharedView,sharedViewHref,listRoute,shareUrl}from'../components/list-sharing.js';

import {renderReviewActions} from '../components/review-actions.js';
import {columnLayout} from '../components/table-columns.js';
import {forecastSummary} from '../components/forecast-summary.js';
export async function table(root,name,options={}){
 const identity=[state.user.id,state.workspace.id,state.account?.id||'all',name,...(name==='report-details'?[options.extra?.report,options.extra?.metric,options.extra?.from,options.extra?.to]:[])].join(':');
 const routeParams=typeof location!=='undefined'?readRoute():new URLSearchParams();
 let shared;try{shared=readSharedView(routeParams,name);}catch(error){root.innerHTML='<div class="alert alert-danger" role="alert">'+esc(error.message)+' <a href="#'+esc(listRoute(name))+'">فتح الجدول بدون الرابط</a></div>';return;}
 const appliesToTable=!routeParams.has('table')||routeParams.get('table')===name;
 const candidateSnapshot=['orders','sales'].includes(name)&&!shared?readReturnState(routeParams.get('restore')):null;
 const snapshot=candidateSnapshot?.view===name&&candidateSnapshot?.workspaceId===state.workspace.id&&candidateSnapshot.accountId===(state.account?.id||'all')?candidateSnapshot:null;
 const notification=(appliesToTable?routeParams.get('notification'):null)||snapshot?.notification||null,returnToken=snapshot?routeParams.get('restore'):newReturnToken();let restoredDone=!snapshot;
 const key='axel.filters.v1:'+identity+(notification?':notification':''),preferenceKey='axel.list.v1:'+identity;
 let model=notification?{q:'',filters:{match:'all',rules:[]}}:readFilterState(key),page=1,pageSize=50,sort='',dir='asc',bucket='auto',sequence=0,panel=null,initialized=false,prefs=null,lastData=null;
 if(appliesToTable&&routeParams.has('filters')){try{model={q:routeParams.get('q')||'',filters:JSON.parse(routeParams.get('filters'))};}catch{root.innerHTML='<div class="alert alert-danger">صيغة فلاتر الرابط غير صالحة. <a href="#'+listRoute(name)+'">فتح الجدول بدون الرابط</a></div>';return;}}
 if(shared)({model,page,pageSize,sort,dir,bucket}=shared);
 if(snapshot){model=snapshot.model;page=Number.isSafeInteger(snapshot.page)&&snapshot.page>0?snapshot.page:1;pageSize=[10,25,50,100,200].includes(snapshot.pageSize)?snapshot.pageSize:50;sort=typeof snapshot.sort==='string'?snapshot.sort:'';dir=snapshot.dir==='desc'?'desc':'asc';bucket=['day','week','month'].includes(snapshot.bucket)?snapshot.bucket:'auto';}
 let pending=false,failure=null,filterDirty=false,controller=null;
 const saves=new Set();
 const extra={...(options.extra||{}),...(notification?{notification}:{})};
 function remember(){if(!['orders','sales'].includes(name)||!initialized||!lastData||!restoredDone||filterDirty)return;const viewport=root.querySelector('.table-responsive');saveReturnState(returnToken,{view:name,workspaceId:state.workspace.id,accountId:state.account?.id||'all',model,page,pageSize,sort,dir,bucket,notification,scrollY:window.scrollY||0,tableTop:viewport?.scrollTop||0,tableLeft:viewport?.scrollLeft||0,analyticsOpen:!!root.querySelector('.list-analytics')?.open,advancedOpen:!!root.querySelector('.advanced-filters')?.open});}
 function fullOrderLink(row){const account=state.workspace.accounts?.find(account=>account.name===row.account)||state.account;if(!account||!row.orderId)return '';return orderHref(row.orderId,account.id,state.workspace.id,returnToken);}
 function lockResults(){
  const results=root.querySelector('.table-results');if(!results)return;
  const locked=pending||!!failure;results.inert=locked;
  results.querySelectorAll('button,input,select').forEach(element=>{if(locked){if(!element.hasAttribute('data-before-busy'))element.dataset.beforeBusy=String(element.disabled);element.disabled=true;}else if(element.hasAttribute('data-before-busy')){element.disabled=element.dataset.beforeBusy==='true';delete element.dataset.beforeBusy;}});
  const share=results.querySelector('[data-share-view]');if(share){share.disabled=locked||filterDirty;share.title=filterDirty?'طبّق التغييرات قبل مشاركة العرض':'مشاركة البحث والفلاتر والصفحة والترتيب في النطاق الحالي';}
  if(locked||filterDirty)results.querySelector('[data-share-fallback]')?.remove();
  results.querySelectorAll('[contenteditable]').forEach(element=>{if(locked){if(!element.hasAttribute('data-editable-before-busy'))element.dataset.editableBeforeBusy=element.getAttribute('contenteditable');element.setAttribute('contenteditable','false');}else if(element.hasAttribute('data-editable-before-busy')){element.setAttribute('contenteditable',element.dataset.editableBeforeBusy);delete element.dataset.editableBeforeBusy;}});
  results.querySelectorAll('a[href*="/export?"],a[data-export-href]').forEach(link=>{if(pending||failure||filterDirty){if(link.hasAttribute('href'))link.dataset.exportHref=link.getAttribute('href');link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.tabIndex=-1;link.title=filterDirty?'طبّق التغييرات أو استعد العرض السابق قبل التصدير':'التصدير متوقف حتى تأكيد نطاق النتائج';}else if(link.dataset.exportHref){link.setAttribute('href',link.dataset.exportHref);delete link.dataset.exportHref;link.removeAttribute('aria-disabled');link.removeAttribute('tabindex');}});
  results.querySelectorAll('[data-open-order],[data-drill-link]').forEach(link=>{if(pending||failure||filterDirty){if(link.hasAttribute('href'))link.dataset.orderHref=link.getAttribute('href');link.removeAttribute('href');link.setAttribute('aria-disabled','true');link.tabIndex=-1;}else if(link.dataset.orderHref){link.setAttribute('href',link.dataset.orderHref);delete link.dataset.orderHref;link.removeAttribute('aria-disabled');link.removeAttribute('tabindex');}});
 }
 function paintRequestState(){
  root.setAttribute('aria-busy',String(pending));const status=root.querySelector('[data-list-status]');
  if(status){status.hidden=!pending;status.textContent=saves.size?'جاري تأكيد حفظ التعديلات قبل تحديث النتائج…':lastData?'جاري تحديث النتائج… النتائج السابقة معروضة مؤقتًا، والتصدير والإجراءات متوقفة.':'جاري تحميل البيانات…';}
  const error=root.querySelector('[data-list-error]');if(error){error.hidden=!failure;if(failure){error.innerHTML='<span>'+esc(failure.message)+' · '+(lastData?'النتائج السابقة محفوظة.':'لم يتم تحميل البيانات.')+'</span><div><button type="button" class="btn btn-sm" data-list-retry>إعادة المحاولة</button>'+(lastData?'<button type="button" class="btn btn-sm" data-list-restore>استعادة العرض السابق</button>':'<button type="button" class="btn btn-sm" data-list-clear>مسح الفلاتر وإعادة المحاولة</button>')+'</div>';error.querySelector('[data-list-retry]').onclick=()=>failure.changes.fromFilter&&panel?panel.setState(failure.candidate):request(failure.candidate,failure.changes);if(lastData)error.querySelector('[data-list-restore]').onclick=restore;else error.querySelector('[data-list-clear]').onclick=()=>{localStorage.removeItem(key);return request({q:'',filters:{match:'all',rules:[]}},{page:1});};}}
  lockResults();
 }
 function restore(){failure=null;panel?.restoreApplied();filterDirty=false;if(lastData)paintResults(lastData);paintRequestState();}
 function cell(row,col){
  const value=row[col.k],display=valueLabel(col.k,value,col.labels);
  if(['orders','sales'].includes(name)&&col.k==='itemPrice'&&value===null)return '<span class="d-block">المؤكد: غير متاح</span>'+(Number.isFinite(row.estimatedItemPrice)?'<strong class="d-block text-warning" title="'+esc(row.priceReason)+'">تقديري: '+fmt(row.estimatedItemPrice)+' ج.م</strong>':'<small class="d-block">'+esc(row.priceStatus||'بانتظار مبلغ Amazon')+'</small>');
  if(['dashboard','forecast','goods'].includes(name)&&col.t==='m'){const account=col.k==='total'?(state.account?.id||'all'):col.k;return '<a data-drill-link href="'+esc(reportHref(name,row.id,account,extra.from||state.from,extra.to||state.to))+'" title="عرض السجلات المكوّنة لهذا الرقم">'+fmt(value)+' ↗</a>';}
  if(name==='monthly'&&col.k==='net'){const from=row.month+'-01',end=new Date(Date.UTC(+row.month.slice(0,4),+row.month.slice(5,7),0)).toISOString().slice(0,10),to=end>new Date().toISOString().slice(0,10)?new Date().toISOString().slice(0,10):end;return '<a data-drill-link href="'+esc(reportHref('dashboard','Net Sales',state.account?.id||'all',from,to))+'">'+fmt(value)+' ↗</a>';}
  if(col.k==='sku'&&value&&['inventory','shipments','orders','sales','returns','refunds','claims','reimbursements','losses','removals','ledger','reorder'].includes(name)){const account=state.workspace.accounts?.find(a=>a.name===row.account);if(account)return '<a data-drill-link href="'+esc(productHref(String(value),account.id))+'" title="دورة حياة المنتج"><bdi dir="ltr">'+esc(value)+'</bdi></a>';}
  if(name==='report-details'&&col.k==='orderId'&&fullOrderLink(row))return '<a data-drill-link href="'+esc(orderHref(row.orderId,state.workspace.accounts.find(a=>a.name===row.account)?.id||state.account?.id))+'">'+esc(value)+' ↗</a>';
  if(['orders','sales'].includes(name)&&col.k==='salesTreatment'&&row.salesTreatmentLabel)return esc(row.salesTreatmentLabel);
  if(['orders','sales'].includes(name)&&col.k==='removalReference'&&value){const account=state.workspace.accounts.find(a=>a.name===row.account)?.id;if(account)return '<a data-drill-link href="'+esc(scopedHref('removals',{filters:JSON.stringify({match:'all',rules:[{field:'recordId',op:'in',value:row.removalRecordIds.map(String)}]})},account))+'">'+esc(value)+' ↗</a>';}
  if(['orders','sales'].includes(name)&&col.k==='orderId'&&fullOrderLink(row))return '<a href="'+esc(fullOrderLink(row))+'" data-open-order><bdi dir="ltr">'+esc(value)+'</bdi></a>';
  if(['data-quality','report-details','unreimbursed'].includes(name)&&col.t==='l'&&/^#[a-z-]+\?/.test(value||''))return '<a data-drill-link href="'+esc(value)+'">'+esc(name!=='data-quality'?'فتح السجل الأصلي ←':col.k==='recordsLink'?'فتح السجلات ←':'استكمال البيانات ←')+'</a>';
  if(col.t==='l')return /^https?:\/\//i.test(value||'')?'<a href="'+esc(value)+'" target="_blank" rel="noopener noreferrer">فتح ↗</a>':'—';
  if(col.t==='m'||col.t==='n')return value==null?(['cost','unitCost','totalCost','stockValue','total','lossValue','productCost','returnedCost','claimCost','loss','profit'].includes(col.k)&&row.costStatus==='ناقصة'?'غير متاحة':col.t==='m'?fmt(null):'—'):'<bdi dir="ltr">'+fmt(Number(value))+'</bdi>';
  if(col.t==='d')return value?'<bdi dir="ltr">'+esc(String(value).includes('T')?dateTime(value):value)+'</bdi>':'—';
  if(['status','readStatus','costStatus','check','reimbStatus','claimStatus'].includes(col.k)&&value)return '<span class="record-status '+statusTone(value)+'">'+esc(display)+'</span>';
  if(['sku','asin','fnsku','orderId','order','po','reference','reimbursementId','caseId','username'].includes(col.k))return '<bdi dir="ltr">'+esc(value??'—')+'</bdi>';
  return '<bdi dir="auto">'+esc(display)+'</bdi>';
 }
 let detailOpener=null,costEditor=null;
 function closeDialog(){if(costEditor&&!costEditor.canClose())return;costEditor?.dispose();costEditor=null;const dialog=root.querySelector('dialog');if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');if(detailOpener?.isConnected)detailOpener.focus();}
 function details(row,costsOnly=false){
  costEditor?.dispose();costEditor=null;
  detailOpener=document.activeElement;
  const dialog=root.querySelector('dialog');dialog.innerHTML='<div class="record-dialog-heading"><div><small>'+esc(['orders','sales'].includes(name)?'تفاصيل بند الطلب':titles[name]||'تفاصيل السجل')+'</small><h2>'+esc(['orders','sales'].includes(name)?[row.orderId,row.sku].filter(Boolean).join(' · '):row.orderId||row.sku||row.po||row.name||'تفاصيل السجل')+'</h2></div><button type="button" class="btn btn-icon" data-detail-close aria-label="إغلاق التفاصيل">×</button></div>'+(['orders','sales'].includes(name)?'<p class="record-detail-note">هذه بيانات بند واحد، وليست إجمالي الطلب بكل منتجاته.</p>':'')+'<dl class="record-fields">'+lastData.cols.map(col=>'<div><dt>'+esc(col.label)+'</dt><dd>'+cell(row,col)+'</dd></div>').join('')+'</dl>';
  if(name==='inventory'||name==='reorder'){dialog.innerHTML=productDetails(row,lastData.cols,cell);dialog.setAttribute('aria-label','تفاصيل المنتج: '+(row.name||row.sku||''));}
  if(costsOnly){dialog.innerHTML='<div class="record-dialog-heading"><div><h2>تكاليف المنتج واختيار المصدر</h2><p dir="auto">'+esc(row.name||row.asin)+'</p></div><button type="button" class="btn btn-icon" data-detail-close aria-label="إغلاق التفاصيل">×</button></div><section data-product-costs></section>';dialog.setAttribute('aria-label','تكاليف المنتج');const account=state.workspace.accounts?.find(a=>a.name===row.account);if(account)costEditor=mountProductCosts(dialog.querySelector('[data-product-costs]'),{asin:row.asin,account:account.id,workspace:state.workspace.id,onSaved:()=>request()});}
  dialog.oncancel=event=>{event.preventDefault();closeDialog();};
  dialog.querySelector('[data-detail-close]').onclick=closeDialog;dialog.onclick=event=>{if(event.target===dialog)closeDialog();};dialog.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();closeDialog();}};
  if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');dialog.querySelector('[data-detail-close]').focus();
 }
 function paintResults(data,keepColumnsOpen=false){
  lastData=data;const results=root.querySelector('.table-results'),cols=data.cols.filter(col=>prefs.columns.has(col.k)),pages=Math.max(1,Math.ceil(data.total/pageSize));
  const exportParams=query({...extra,q:model.q,filters:JSON.stringify(model.filters),sort,dir});
  const first=data.total?(page-1)*pageSize+1:0,last=data.total?first+data.rows.length-1:0;
  const actionWidth=['orders','sales'].includes(name)?220:130,tableWidth=cols.reduce((n,col)=>n+columnLayout(col).width,actionWidth);
  results.innerHTML=`<section class="card list-data-card density-${prefs.density}"><div class="table-toolbar"><div class="list-result-heading"><strong>${esc(titles[name]||'السجلات')}</strong><span><b>${fmt(data.total)}</b> سجل مطابق من ${fmt(data.baseTotal)}${data.period?` · الفترة <bdi dir="ltr">${esc(data.period.from)} → ${esc(data.period.to)}</bdi>`:''}</span></div><div class="list-table-actions"><button type="button" class="btn btn-sm" data-refresh aria-label="تحديث بيانات الجدول">↻ تحديث</button><details class="table-column-picker" ${keepColumnsOpen?'open':''}><summary class="btn btn-sm">الأعمدة (${fmt(cols.length)})</summary><div class="table-column-menu" role="group" aria-label="الأعمدة الظاهرة"><strong>الأعمدة الظاهرة</strong>${data.cols.map(col=>`<label><input type="checkbox" data-column="${col.k}" ${prefs.columns.has(col.k)?'checked':''}>${esc(col.label)}</label>`).join('')}<button type="button" class="btn btn-sm" data-columns-all>إظهار كل الأعمدة</button></div></details><select class="form-select form-select-sm list-density" data-density aria-label="كثافة الصفوف"><option value="comfortable" ${prefs.density==='comfortable'?'selected':''}>صفوف مريحة</option><option value="compact" ${prefs.density==='compact'?'selected':''}>صفوف مكثفة</option></select><a class="btn btn-outline-primary btn-sm" href="/api/views/${name}/export?${exportParams}" title="تصدير كل الأعمدة للنتائج المطابقة">تصدير CSV ↓</a></div></div>${data.rows.length?`<div class="table-responsive"><table class="table table-vcenter table-hover data-grid" style="width:${tableWidth}px"><colgroup>${cols.map(col=>`<col style="width:${columnLayout(col).width}px">`).join('')}<col style="width:${actionWidth}px"></colgroup><caption class="visually-hidden">${esc(titles[name]||name)} · ${fmt(data.total)} سجل مطابق</caption><thead><tr>${cols.map(col=>`<th scope="col" aria-sort="${sort===col.k?(dir==='asc'?'ascending':'descending'):'none'}"><button type="button" class="table-sort" data-sort="${col.k}">${esc(col.label)} <span aria-hidden="true">${sort===col.k?(dir==='asc'?'↑':'↓'):'↕'}</span></button></th>`).join('')}<th scope="col" class="record-actions">الإجراءات</th></tr></thead><tbody>${data.rows.map((row,index)=>`<tr${row.replacementStatus?' class="row-replaced" title="'+esc(row.replacementStatus+' · '+(row.replacementOrderId||''))+'"':''}>${cols.map(col=>`<td ${col.edit?`contenteditable="true" role="textbox" aria-label="${esc(col.label)}" data-id="${row.id}" data-field="${col.k}"`:''} class="cell-${columnLayout(col).kind}"><div class="cell-content">${cell(row,col)}</div></td>`).join('')}<td class="record-actions"><div class="record-action-buttons">${['orders','sales'].includes(name)&&fullOrderLink(row)?`<a class="btn btn-sm btn-outline-primary" href="${esc(fullOrderLink(row))}" data-open-order>فتح الطلب</a>`:''}<button type="button" class="btn btn-sm btn-record-detail" data-details="${index}">${['orders','sales'].includes(name)?'تفاصيل البند':'التفاصيل'}</button>${['inventory','reorder','sheet-costs'].includes(name)&&row.asin?`<button type="button" class="btn btn-sm btn-outline-primary" data-costs="${index}">تكاليف البلدان</button>`:''}${options.actions?options.actions(row):''}</div></td></tr>`).join('')}</tbody></table></div>`:empty('لا توجد نتائج مطابقة؛ عدّل البحث أو الفلاتر لعرض البيانات')}<div class="table-footer"><span>عرض ${fmt(first)}–${fmt(last)} من ${fmt(data.total)}</span><label class="list-page-size">في الصفحة <select class="form-select form-select-sm" data-page-size aria-label="عدد الصفوف في الصفحة">${[10,25,50,100,200].map(n=>`<option value="${n}" ${n===pageSize?'selected':''}>${n}</option>`).join('')}</select></label><form class="list-pagination" data-page-form><button type="button" data-prev class="btn btn-sm" ${page<=1?'disabled':''}>السابق</button><label>صفحة <input type="number" lang="en" min="1" max="${pages}" value="${page}" data-page-number aria-label="رقم الصفحة"> من ${fmt(pages)}</label><button type="submit" class="btn btn-sm" aria-label="الانتقال إلى الصفحة">انتقال</button><button type="button" data-next class="btn btn-sm" ${page>=pages?'disabled':''}>التالي</button></form></div></section>${data.cols.some(col=>col.edit)?'<p class="help-text mt-2">الحقول المظللة قابلة للتعديل. اضغط خارج الحقل للحفظ.</p>':''}`;
  const emptyRoot=results.querySelector('.empty');if(emptyRoot){emptyRoot.querySelector('.empty-title').textContent=data.baseTotal===0?(name==='report-details'?'لا توجد سجلات مكوّنة لهذا البند في النطاق المحدد':'لا توجد سجلات مستوردة في النطاق الحالي'):'لا توجد نتائج تطابق البحث والفلاتر';const subtitle=emptyRoot.querySelector('.empty-subtitle');if(subtitle)subtitle.textContent=data.baseTotal===0?'راجع الحساب ومصادر البيانات أو الفترة المحددة.':'السجلات موجودة؛ غيّر شروط البحث أو امسح الفلاتر.';emptyRoot.insertAdjacentHTML('beforeend',data.baseTotal>0?'<button type="button" class="btn btn-primary" data-empty-reset>مسح البحث والفلاتر</button>':['inventory','orders','returns','shipments','ledger','reimbursements','transactions','reorder','claims','losses','removals'].includes(name)?'<a class="btn" href="'+esc(scopedHref('sync'))+'">مراجعة مصادر البيانات</a>':'');emptyRoot.querySelector('[data-empty-reset]')?.addEventListener('click',()=>panel.setState({q:'',filters:{match:'all',rules:[]}}));}
  results.querySelectorAll('.table-responsive').forEach(viewport=>{viewport.tabIndex=0;viewport.setAttribute('role','region');viewport.setAttribute('aria-label','جدول '+(titles[name]||name)+'؛ يمكن تمريره أفقيًا ورأسيًا');});
  const run=()=>request();
  const share=root.ownerDocument.createElement('button');share.type='button';share.className='btn btn-sm';share.dataset.shareView='';share.textContent='نسخ رابط العرض';results.querySelector('.list-table-actions').append(share);
  share.onclick=async()=>{
   if(pending||failure||filterDirty)return;
   const href=sharedViewHref({name,workspace:state.workspace.id,account:state.account?.id||'all',model,page,pageSize,sort,dir,bucket,extra}),url=shareUrl(pretty(href),location,document.querySelector('meta[name="axel-share-origin"]')?.content);
   try{if(!window.navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await window.navigator.clipboard.writeText(url);toast('تم نسخ رابط العرض؛ البيانات تظهر حسب صلاحيات من يفتحه');}
   catch{if(!share.isConnected||pending||failure||filterDirty)return;results.querySelector('[data-share-fallback]')?.remove();const fallback=root.ownerDocument.createElement('div');fallback.dataset.shareFallback='';fallback.className='list-share-fallback';fallback.innerHTML='<label>رابط العرض للنسخ<input class="form-control" readonly dir="ltr" aria-label="رابط العرض للنسخ"></label><p>اضغط Ctrl+C أو انسخ الرابط من الحقل. الرابط يحفظ إعدادات العرض ويعرض البيانات الحالية حسب صلاحيات المستخدم.</p>';results.querySelector('.table-toolbar').after(fallback);const input=fallback.querySelector('input');input.value=url;input.focus();input.select();}
  };
  results.querySelector('[data-prev]').onclick=()=>request(model,{page:page-1});results.querySelector('[data-next]').onclick=()=>request(model,{page:page+1});results.querySelector('[data-refresh]').onclick=run;
  results.querySelector('[data-page-size]').onchange=event=>request(model,{pageSize:+event.target.value,page:1});
  results.querySelector('[data-page-form]').onsubmit=event=>{event.preventDefault();void request(model,{page:Math.min(pages,Math.max(1,Number(results.querySelector('[data-page-number]').value)||1))});};
  results.querySelectorAll('[data-sort]').forEach(button=>button.onclick=()=>request(model,{dir:sort===button.dataset.sort&&dir==='asc'?'desc':'asc',sort:button.dataset.sort,page:1}));
  results.querySelectorAll('[data-costs]').forEach(button=>button.onclick=()=>details(data.rows[+button.dataset.costs],true));
  results.querySelectorAll('[data-details]').forEach(button=>button.onclick=()=>details(data.rows[+button.dataset.details]));
  results.querySelectorAll('[data-open-order]').forEach(link=>link.onclick=event=>{if(pending||failure||filterDirty){event.preventDefault();return;}remember();const params=new URLSearchParams({workspace:state.workspace.id,account:state.account?.id||'all',restore:returnToken,...(notification?{notification}:{})});window.history.replaceState(window.history.state,'','#'+name+'?'+params);});
  results.querySelector('[data-density]').onchange=event=>{prefs.density=event.target.value;saveListPreferences(preferenceKey,prefs);paintResults(data);};
  results.querySelectorAll('[data-column]').forEach(input=>input.onchange=()=>{if(!input.checked&&prefs.columns.size===1){input.checked=true;return;}if(input.checked)prefs.columns.add(input.dataset.column);else prefs.columns.delete(input.dataset.column);saveListPreferences(preferenceKey,prefs);paintResults(data,true);results.querySelector('[data-column="'+input.dataset.column+'"]').focus();});
  results.querySelector('[data-columns-all]').onclick=()=>{prefs.columns=new Set(data.cols.map(col=>col.k));saveListPreferences(preferenceKey,prefs);paintResults(data,true);};
  results.querySelectorAll('[contenteditable]').forEach(element=>{let old=element.textContent;element.onblur=async()=>{if(element.textContent===old)return;const value=element.textContent;const save=api('/api/edit',{view:name,id:+element.dataset.id,field:element.dataset.field,value},true,{signal:AbortSignal.timeout(20000)});saves.add(save);element.dispatchEvent(new CustomEvent('axel:form-saving',{bubbles:true}));element.dataset.saveState='saving';element.setAttribute('aria-busy','true');try{await save;old=value;element.dispatchEvent(new CustomEvent('axel:form-saved',{bubbles:true}));element.dataset.saveState='saved';toast('تم الحفظ');}catch(error){element.textContent=old;element.dispatchEvent(new CustomEvent('axel:form-failed',{bubbles:true}));element.dataset.saveState='error';element.title='تعذّر تأكيد الحفظ؛ أعد تحميل النتائج للتحقق';toast(error.message,true);}finally{saves.delete(save);element.removeAttribute('aria-busy');if(!pending)void run();}};});
  options.bindActions?.(results,()=>request());
  lockResults();
 }
 // Ask the server for charts only when the analytics panel is open (or will open from a restored snapshot).
 const chartsWanted=()=>{const panel=root.querySelector('.list-analytics');return panel?panel.open:!!snapshot?.analyticsOpen;};
 const request=async(candidate=model,changes={})=>{
  if(!root.isConnected)return false;
  const editing=document.activeElement;if(editing&&root.contains(editing)&&editing.matches('[contenteditable="true"]'))editing.blur();
  if(!initialized&&!root.querySelector('[data-list-status]'))root.innerHTML='<div class="list-request-status" data-list-status role="status" aria-live="polite"></div><div class="list-request-error" data-list-error role="alert" hidden></div>';
  const current=++sequence;controller?.abort();controller=new AbortController();pending=true;failure=null;paintRequestState();
  const desired=JSON.parse(JSON.stringify(candidate)),target={page,pageSize,sort,dir,bucket,...changes};
  const params={...extra,page:target.page,pageSize:target.pageSize,meta:initialized?'0':'1',q:desired.q,filters:JSON.stringify(desired.filters),sort:target.sort,dir:target.dir,...(target.bucket!=='auto'?{bucket:target.bucket}:{}),...(chartsWanted()?{}:{charts:'0'})};
  try{
   if(saves.size)await Promise.all([...saves]);if(current!==sequence||!root.isConnected)return false;
   // A slow answer (the server recalculating after new Amazon data) is waited for and retried, not shown as a failure:
   // 30 seconds, then one more attempt of 60 seconds. Only a real error or both attempts timing out fail the page.
   let data;
   for(const [attempt,limit] of [[1,30000],[2,60000]]){
    const signal=typeof AbortSignal.any==='function'?AbortSignal.any([controller.signal,AbortSignal.timeout(limit)]):controller.signal;
    try{data=await api('/api/views/'+name+'?'+new URLSearchParams(params),undefined,true,{signal});break;}
    catch(error){if(error.name!=='TimeoutError'||attempt===2||controller.signal.aborted||current!==sequence)throw error;const status=root.querySelector('[data-list-status]');if(status){status.hidden=false;status.textContent='البيانات بتتحدّث دلوقتي من أمازون؛ لسه بنحمّل…';}}
   }
   if(current!==sequence||!root.isConnected)return false;
   if(!Array.isArray(data.rows)||!Array.isArray(data.cols)||!Number.isSafeInteger(data.page)||data.page<1||!Number.isSafeInteger(data.total)||data.total<0||!initialized&&!Array.isArray(data.filterMeta?.columns))throw Error('استجابة البيانات غير مكتملة؛ أعد المحاولة');
   data.cols=localizedColumns(data.cols);
   model=desired;page=data.page;pageSize=data.pageSize||target.pageSize;sort=target.sort;dir=target.dir;bucket=target.bucket;
   if(!initialized){
    root.innerHTML='<div class="table-entry"></div><div class="table-sources"></div><div class="table-summary"></div><details class="list-analytics"><summary>تحليل النتائج والرسوم <span>عرض / إخفاء</span></summary><div class="table-analytics"></div></details><div class="table-filter"></div><div class="list-request-status" data-list-status role="status" aria-live="polite" hidden></div><div class="list-request-error" data-list-error role="alert" hidden></div><div class="table-results"></div>'+(name==='returns'?'<div class="table-companion"></div>':'')+'<dialog class="record-dialog" aria-label="تفاصيل السجل"></dialog>';
    prefs=listPreferences(preferenceKey,name,data.cols);
    panel=mountSmartFilter(root.querySelector('.table-filter'),{meta:data.filterMeta,initial:model,key,name,extra,onDirtyChange:value=>{filterDirty=value;paintRequestState();if(!value)remember();},onChange:next=>request(next,{page:1,fromFilter:true})});
    initialized=true;if(options.entry!==false)entry(options.entryRoot||root.querySelector('.table-entry'),name,()=>request());
    if(snapshot){root.querySelector('.list-analytics').open=!!snapshot.analyticsOpen;root.querySelector('.advanced-filters').open=!!snapshot.advancedOpen;}
   }
   const summary=root.querySelector('.table-summary');renderSummary(summary,data.summary);const reportRoot=document.createElement('div');summary.append(reportRoot);reportSummary(reportRoot,data);
   panel.updateMeta?.(data.filterFacets,data.presetCounts);
   root.querySelector('[data-show-missing]')?.addEventListener('click',async()=>{await panel.setState({q:'',filters:{match:'all',rules:[{field:'contribution',op:'empty'}]}});root.querySelector('.table-filter')?.scrollIntoView?.({block:'start'});});
   sourceStatus(root.querySelector('.table-sources'),data.sources);
   if(data.notification)summary.insertAdjacentHTML('afterbegin','<div class="alert alert-info d-flex justify-content-between gap-2"><span>'+esc(data.notification.title)+' · '+(data.notification.exact?'عرض السجلات المرتبطة بالإشعار':'إشعار عام؛ عرض بيانات الحساب')+'</span><a href="#'+name+'">عرض الكل</a></div>');
   const chartSection=root.querySelector('.list-analytics');chartSection.hidden=!(data.analytics?.charts?.length||data.analytics?.cards?.length);
   const draw=()=>renderCharts(root.querySelector('.table-analytics'),chartSection.open?data.analytics:null,{bucket,onBucket:value=>request(model,{bucket:value,page:1})});/* Charts are computed only while this panel is open; opening it fetches them for the current results. */chartSection.ontoggle=()=>{if(chartSection.open&&!data.analytics)void request(model);else draw();};draw();
   paintResults(data);
   // Returns: what was refunded to customers for the same search and filters, right under the list.
   if(name==='returns')void refundsCompanion(root.querySelector('.table-companion'),model);
   if(snapshot&&!restoredDone){const applyScroll=()=>{if(!root.isConnected||current!==sequence)return;const viewport=root.querySelector('.table-responsive');if(viewport){viewport.scrollTop=Number(snapshot.tableTop)||0;viewport.scrollLeft=Number(snapshot.tableLeft)||0;}window.scrollTo(0,Math.max(0,Number(snapshot.scrollY)||0));restoredDone=true;remember();};if(window.requestAnimationFrame)window.requestAnimationFrame(applyScroll);else queueMicrotask(applyScroll);}else remember();return true;
  }catch(error){if(current!==sequence||!root.isConnected)return false;failure={candidate:desired,changes:{...target},message:error.name==='TimeoutError'?'استغرق تحميل البيانات وقتًا أطول من المتوقع':error.name==='TypeError'?'تعذّر الاتصال بالخادم؛ تحقق من الشبكة ثم أعد المحاولة':error.message||'تعذّر تحميل البيانات'};return false;}
  finally{if(current===sequence){pending=false;paintRequestState();}}
 };
 await request();
 return {reload:()=>request(),getState:()=>model,setFilters:filters=>panel.setState({q:model.q,filters})};
}
function renderSummary(root,summary){
 if(!summary){root.innerHTML='';return;}
 if(summary.paymentTotals){
  // Column totals in Amazon's own terms: compare them with the totals of Amazon's payments report for the same dates.
  const egp=v=>`<bdi dir="ltr">${fmt(v)}</bdi>`,t=summary.totals,labels=[['productSales','product sales'],['shippingCredits','shipping credits'],['promotionalRebates','promotional rebates'],['sellingFees','selling fees'],['fbaFees','fba fees'],['otherTransactionFees','other transaction fees'],['other','other'],['total','total']];
  root.innerHTML=`<div class="alert alert-info">نفس طريقة تقرير المدفوعات (Custom Transaction) بتاع أمازون: الفترة بأيام مصر زي أمازون، والوقت مكتوب UTC زي تقريرهم، وفيه المؤجل والمصروف مع عمود Transaction Status. فلتر بنفس تواريخ تقرير أمازون وقارن الإجماليات أو نزّل CSV.</div><div class="business-kpis payment-kpis"><div><span>عدد السطور</span><strong>${fmt(summary.lines)}</strong><small>${fmt(summary.orders)} طلب</small></div>${labels.map(([k,label])=>`<div><span dir="ltr">${label}</span><strong>${egp(t[k])}</strong></div>`).join('')}</div>${summary.expenses?`<h3 class="h4 mt-3">المصاريف (نفس كارت النظرة العامة)</h3><div class="business-kpis payment-kpis"><div><span>إجمالي المصاريف</span><strong>${egp(summary.expenses.total)} ج.م</strong></div>${summary.expenses.rows.map(x=>`<div><span>${esc(x.label)}</span><strong>${egp(x.amount)} ج.م</strong></div>`).join('')}${summary.expenses.credits.map(x=>`<div><span>لصالحك: ${esc(x.label)}</span><strong>${egp(x.amount)} ج.م</strong></div>`).join('')}</div>`:''}`;
  return;
 }
 if(summary.expenseTotals){
  // Expense lines in the current filter, totalled per fee type: the overview card's figures, line by line below.
  const egp=v=>`<bdi dir="ltr">${fmt(v)}</bdi> ج.م`;
  root.innerHTML=`<div class="alert alert-info">بنفس طريقة تقرير مدفوعات أمازون (Custom Transaction): كل سطر في يوم تسجيله عند أمازون بتوقيت مصر، ومعاه المعاملات المؤجلة (Deferred) زي تقرير أمازون؛ الرسوم المتوقعة اللي أمازون لسه ما سجلتهاش مش داخلة. نفس أرقام كارت المصاريف في النظرة العامة لنفس الفترة.</div><div class="business-kpis expense-kpis"><div><span>إجمالي المصاريف</span><strong>${egp(summary.total)}</strong><small>${fmt(summary.lines)} سطر</small></div>${(summary.rows||[]).map(x=>`<div><span>${esc(x.label)}</span><strong>${egp(x.amount)}</strong></div>`).join('')}${(summary.credits||[]).map(x=>`<div><span>لصالحك: ${esc(x.label)}</span><strong>${egp(x.amount)}</strong></div>`).join('')}</div><p class="small text-secondary">لتنزيل كل السطور بالتفصيل: زرار «تصدير CSV ↓» تحت (بيتفتح في Excel). في الملف التكاليف موجبة والمبالغ اللي أمازون دفعتها سالبة.</p>`;
  return;
 }
 if(summary.unreimbursed){
  // What Amazon still owes, by kind, valued at product cost.
  const egp=v=>`<bdi dir="ltr">${fmt(v)}</bdi> ج.م`,t=summary.total;
  root.innerHTML=`<div class="business-kpis unreimbursed-kpis"><div><span>إجمالي اللي ما اتعوّضش</span><strong>${fmt(t.units)} وحدة</strong><small>${egp(t.value)} بالتكلفة${t.unknownValue?` + ${fmt(t.unknownValue)} بدون تكلفة`:''} · ${fmt(t.openNow)} حالة تقدر تفتحها دلوقتي</small></div>${summary.types.map(x=>`<div><span>${esc(x.type)}</span><strong>${fmt(x.units)} وحدة</strong><small>${egp(x.value)}${x.unknownValue?` + ${fmt(x.unknownValue)} بدون تكلفة`:''} · ${fmt(x.cases)} حالة</small></div>`).join('')}</div>`;
  return;
 }
 const quality=scopedHref('data-quality',{from:summary.from||state.from,to:summary.to||state.to});
 const historyLink=summary.quality?'<p><a class="btn btn-sm" href="'+esc(scopedHref('data-quality',{from:summary.historyFrom||summary.from,to:new Date().toISOString().slice(0,10)}))+'">مراجعة كل التاريخ المستورد ←</a></p>':'';
 root.innerHTML=forecastSummary(summary)+(summary.forecastNotice?'<div class="alert alert-info">'+esc(summary.forecastNotice)+'</div>':'')+historyLink+(summary.quality?'<div class="alert alert-info">النواقص في الفترة '+esc(summary.from)+' → '+esc(summary.to)+'، مع مشاكل المخزون ومرجع التكلفة الحالي. اختر «فتح السجلات» للمراجعة أو «استكمال البيانات» للمصدر. غيّر الفترة بالأعلى لمراجعة التاريخ السابق.</div>':'')+(Array.isArray(summary.reviewActions)?renderReviewActions(summary.reviewActions):(pendingPayments(summary.fees)+(summary.fees?.some(f=>!f.complete)?'<div class="financial-warning">تغطية تسويات Amazon غير مكتملة؛ صافي الربح يظل غير مكتمل حتى اكتمال الرسوم.</div>':'')+(summary.missingCosts?'<div class="financial-warning">يوجد '+fmt(summary.missingCosts)+' بند طلب بدون تكلفة مؤكدة.</div>':'')+(summary.missingSales?'<div class="financial-warning">يوجد '+fmt(summary.missingSales)+' بند طلب بمبلغ بيع ناقص؛ لا يُحسب صفرًا.</div>':'')))+(!summary.quality&&summary.from?'<p><a class="btn btn-sm" href="'+esc(quality)+'">النواقص ومراجعة الأرقام ←</a></p>':'');
}




