import{mountMobileNavigation}from'./components/mobile-navigation.js';
import{mountSidebarNavigation}from'./components/sidebar-navigation.js';
import{inventoryPage}from'./pages/inventory.js';
import{createDraftGuard}from'./components/draft-guard.js';
import{orderPage}from'./pages/order.js';
import{productPage}from'./pages/product.js';
import{amazonExpensesPage}from'./pages/amazon-expenses.js';
import{businessReportPage}from'./pages/business-report.js';
import{routeParams,installReadableLinks,tidyAddress}from'./components/links.js';
import{mountGlobalSearch}from'./components/global-search.js';
installReadableLinks();

import{api,$,esc,fmt,state,query,toast,empty,DATA_FROM,PERIOD_LISTS}from'./core.js';
import{titles,icon}from'./navigation.js';
import{mountScopeSwitcher}from'./components/scope-switcher.js';
import{cleanupCharts}from'./components/charts.js';
import{createNotificationCenter}from'./components/notification-center.js';
const notificationCenter=createNotificationCenter({getContext:()=>({user:state.user,workspace:state.workspace,account:state.account})});
let disposeScopePicker=()=>{};let globalSearch=null;let mobileNavigation=null,sidebarNavigation=null;
import{authPage}from'./pages/auth.js';
import{overview}from'./pages/overview.js';
import{table}from'./pages/table.js';
import{sheetCosts}from'./pages/sheet-costs.js';
import{finance}from'./pages/finance.js';
import{uploads,notifications,sync,account}from'./pages/operations.js';
import{integrations,workspaces,users}from'./pages/admin.js';
const draftGuard=createDraftGuard();let acceptedHash=location.hash;
let renderVersion=0;
const scopeTitle=()=>state.account?state.account.name:'كل الحسابات';
async function loadWorkspaces(){const data=await api('/api/workspaces',undefined,false);state.workspaces=data.workspaces;state.workspace=data.workspaces.find(w=>w.id===(state.workspace?.id||localStorage.getItem('axel.workspace')))||data.workspaces[0];state.account=state.workspace?.accounts.find(a=>a.id===(state.account?.id||localStorage.getItem('axel.account')))||null;if(!state.workspace)throw Error('لا توجد مساحة عمل متاحة. تواصل مع مالك النظام.');}
async function selectAccount(id){if(!await draftGuard.allow())return;const detailPage=['#order?','#product?'].find(prefix=>location.hash.startsWith(prefix));if(detailPage){const params=routeParams();params.set('workspace',state.workspace.id);params.set('account',id||'all');params.delete('return');window.history.replaceState(null,'',detailPage+params);}else if(location.hash.includes('?'))window.history.replaceState(null,'',location.hash.split('?')[0]);state.account=state.workspace.accounts.find(a=>a.id===id)||null;localStorage.setItem('axel.account',state.account?.id||'all');layout();render();}
function layout(){
 disposeScopePicker();mobileNavigation?.dispose();globalSearch?.dispose();
 $('#app').innerHTML=`<div class="sidebar-overlay" id="sidebar-overlay"></div><aside id="ax-sidebar" class="ax-sidebar" aria-label="القائمة الرئيسية" tabindex="-1"><button type="button" class="btn btn-icon sidebar-close" data-sidebar-close aria-label="إغلاق القائمة">×</button><a class="brand" href="#overview"><span class="brand-mark">A</span><div><strong>AXEL</strong><small>COMMERCE WORKSPACE</small></div></a><div id="scope-picker" class="scope-picker"></div><nav id="sidebar-navigation"></nav><div class="sidebar-user">AXEL ERP · إدارة أعمال أمازون<br><span class="opacity-50">مساحة واحدة. حسابات منظمة.</span></div></aside><div class="ax-main"><header class="ax-topbar"><div class="d-flex align-items-center gap-3"><button id="menu" class="btn btn-icon mobile-menu" aria-label="فتح القائمة">☰</button><div><small>مساحات العمل / ${esc(state.workspace.name)}</small><div class="fw-semibold mt-1">${esc(scopeTitle())}</div></div></div><div id="global-search" class="global-search-slot"></div><div class="top-actions"><div id="notification-center"></div><span class="avatar avatar-sm">${esc((state.user.name||state.user.username)[0].toUpperCase())}</span><div class="top-user-name"><div class="small fw-semibold">${esc(state.user.name||state.user.username)}</div><small>${state.user.role==='owner'?'مالك النظام':'عضو'}</small></div><button id="logout" class="btn btn-sm">خروج</button></div></header><main class="ax-content"><div class="page-heading"><div><h1 id="page-title"></h1><p id="page-subtitle"></p></div><span class="scope-badge">${icon(state.account?'box':'layers')} ${esc(state.workspace.name)} / ${esc(scopeTitle())}</span></div><div class="context-bar"><span class="small text-secondary">${state.account?'البيانات والإجراءات تخص هذا الحساب فقط':'عرض مجمّع لكل حسابات الورك سبيس'}</span><form id="date-form" class="date-form"><label for="from">من</label><input id="from" type="date" lang="en" class="form-control form-control-sm" value="${state.from}" min="${DATA_FROM}" required><label for="to">إلى</label><input id="to" type="date" lang="en" class="form-control form-control-sm" value="${state.to}" min="${DATA_FROM}" required><button class="btn btn-sm btn-outline-primary" type="submit">تطبيق</button></form></div><div id="page" tabindex="-1"></div><footer class="footer-note">AXEL ERP · ${esc(state.workspace.name)} · Amazon Marketplace Operations</footer></main></div>`;
 disposeScopePicker=mountScopeSwitcher($('#scope-picker'),async(workspaceId,accountId)=>{if(!await draftGuard.allow())return;state.workspace=state.workspaces.find(w=>w.id===workspaceId);localStorage.setItem('axel.workspace',workspaceId);selectAccount(accountId);});
 globalSearch=mountGlobalSearch($('#global-search'));
 sidebarNavigation=mountSidebarNavigation($('#sidebar-navigation'),{user:state.user});
 void notificationCenter.mount($('#notification-center'));
 mobileNavigation=mountMobileNavigation({sidebar:$('#ax-sidebar'),main:$('.ax-main'),toggle:$('#menu'),overlay:$('#sidebar-overlay'),closeButton:$('[data-sidebar-close]')});$('#logout').onclick=async()=>{if(!await draftGuard.allow())return;draftGuard.clear();await api('/api/logout',{},false);mobileNavigation?.dispose();notificationCenter.stop();state.user=null;authPage(start);};
 $('#date-form').onsubmit=async e=>{e.preventDefault();if(!await draftGuard.allow())return;if($('#from').value>$('#to').value)return toast('اختر فترة زمنية صحيحة',true);if($('#to').value<DATA_FROM)return toast('البيانات المعروضة تبدأ من '+DATA_FROM,true);if($('#from').value<DATA_FROM)$('#from').value=DATA_FROM;state.from=$('#from').value;state.to=$('#to').value;localStorage.setItem('axel.from',state.from);localStorage.setItem('axel.to',state.to);const page=location.hash.slice(1).split('?')[0],params=routeParams();if(params.has('from')||params.has('to')){params.set('from',state.from);params.set('to',state.to);window.history.replaceState(null,'','#'+page+'?'+params);}render();};
}
function routeError(message){$('#page-title').textContent='الرابط غير متاح';$('#page-subtitle').textContent='راجع مساحة العمل والحساب المطلوبين';$('#page').innerHTML='<section class="card"><div class="card-body"><p role="alert">'+esc(message)+'</p><a class="btn" href="#overview">العودة لنظرة عامة</a></div></section>';}
async function render(){
 if(!state.user||!state.workspace)return;if(!await draftGuard.allow()){window.history.replaceState(null,'',acceptedHash||location.pathname);return;}tidyAddress();acceptedHash=location.hash;const version=++renderVersion;const route=location.hash.slice(1).split('?')[0],params=routeParams();
 const requestedWorkspace=params.get('workspace'),requestedAccount=params.get('account')||'all';
 if(requestedWorkspace){const workspace=state.workspaces.find(w=>w.id===requestedWorkspace);if(!workspace){routeError('ليس لديك وصول إلى مساحة العمل المطلوبة في الرابط');return;}const account=requestedAccount==='all'?null:workspace.accounts.find(a=>a.id===requestedAccount);if(requestedAccount!=='all'&&!account){routeError('الحساب المطلوب في الرابط غير متاح');return;}if(params.get('from')&&params.get('to')&&/^\d{4}-\d{2}-\d{2}$/.test(params.get('from'))&&/^\d{4}-\d{2}-\d{2}$/.test(params.get('to'))&&params.get('from')<=params.get('to')){state.from=params.get('from');state.to=params.get('to');}if(workspace.id!==state.workspace.id||(account?.id||'all')!==(state.account?.id||'all')){state.workspace=workspace;state.account=account;localStorage.setItem('axel.workspace',workspace.id);localStorage.setItem('axel.account',account?.id||'all');layout();}}
 state.page=state.user.pending?'account':route||'overview';if(!titles[state.page])state.page='overview';
 const activeRoute=state.page==='amazon-events'?'integrations':state.page==='order'?'orders':state.page==='product'?'inventory':state.page==='report-details'&&['dashboard','forecast','goods'].includes(params.get('report'))?params.get('report'):state.page;mobileNavigation?.close(false);sidebarNavigation?.setActive(activeRoute);$('#page-title').textContent=titles[state.page];$('#page-subtitle').textContent=state.page==='overview'?'صورة واضحة لأداء حساباتك وعملياتك اليومية.':scopeTitle()+' · '+state.workspace.name;document.title=titles[state.page]+' · AXEL';
 const dated=['overview','dashboard','forecast','goods','data-quality','amazon-expenses','business-report'].includes(state.page)||PERIOD_LISTS.has(state.page);
 $('#from').value=state.from;$('#to').value=state.to;$('#date-form').classList.toggle('d-none',!dated);
 $('.context-bar').classList.toggle('d-none',!dated);
 // Keep the previous page on screen (dimmed) until the new one is ready, so moving between pages does not flash a
 // blank loader; if loading takes longer than a moment, show the new page's own loading state instead.
 const target=$('#page'),previous=[...target.children],routeChanged=target.dataset.route!==state.page;target.dataset.route=state.page;
 const root=document.createElement('div');root.hidden=true;target.append(root);cleanupCharts();root.innerHTML='<div class="loading-state"><span class="spinner-border spinner-border-sm me-2"></span>جاري تحميل البيانات…</div>';const page=state.page;
 let shown=false;const reveal=()=>{if(shown||version!==renderVersion)return;shown=true;for(const node of previous)node.remove();root.hidden=false;target.classList.remove('is-navigating');if(routeChanged)window.scrollTo?.(0,0);};
 target.classList.toggle('is-navigating',previous.length>0);if(!previous.length)reveal();
 const slow=setTimeout(reveal,700);
 try{const pages={inventory:inventoryPage,order:orderPage,product:productPage,'amazon-expenses':amazonExpensesPage,'business-report':businessReportPage,'amazon-events':integrations,'sheet-costs':sheetCosts,overview,uploads,notifications,sync,account,integrations,workspaces,users};if(pages[page])await pages[page](root);else if(['dashboard','forecast','goods','monthly','report-details','data-quality'].includes(page))await finance(root,page);else await table(root,page);clearTimeout(slow);reveal();if(version===renderVersion){draftGuard.watch(root);target.focus({preventScroll:true});}}
 catch(e){clearTimeout(slow);if(version===renderVersion){target.classList.remove('is-navigating');target.innerHTML=`<section class="card"><div class="card-body"><h2 class="card-title">تعذّر تحميل الصفحة</h2><p role="alert">${esc(e.message)}</p><button class="btn btn-primary" data-page-retry>إعادة المحاولة</button></div></section>`;target.querySelector('[data-page-retry]').onclick=render;target.focus({preventScroll:true});}}
 void notificationCenter.refresh();
}
async function start(){try{await loadWorkspaces();layout();await render();}catch(e){$('#app').innerHTML=`<div class="alert alert-danger m-4">${esc(e.message)} <button id="retry" class="btn">إعادة المحاولة</button></div>`;$('#retry').onclick=()=>location.reload();}}
document.addEventListener('axel:navigate',render);window.addEventListener('hashchange',render);document.addEventListener('axel:scope',e=>selectAccount(e.detail));document.addEventListener('axel:reload-workspaces',async()=>{await loadWorkspaces();layout();render();});document.addEventListener('axel:notifications-count',e=>{const label=$('[data-page-unread]');if(label)label.textContent=fmt(e.detail.unread)+' غير مقروء في النطاق';});
document.addEventListener('axel:notifications-updated',()=>{if(state.page==='notifications')void render();});
try{state.user=(await api('/api/me',undefined,false)).user;if(state.user)await start();else authPage(start);}catch(e){$('#app').innerHTML=`<div class="alert alert-danger m-4">${esc(e.message)}</div>`;}







