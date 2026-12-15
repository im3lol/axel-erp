import {esc, state} from '../core.js';
import {icon} from '../navigation.js';

// A single picker changes workspace and account together, including keyboard navigation.
export function mountScopeSwitcher(root, onSelect) {
 const current=state.account;
 root.innerHTML=`<button type="button" class="scope-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="scope-options" id="scope-trigger"><span class="scope-avatar">${icon(current?'box':'layers')}</span><span class="scope-trigger-text"><small>${esc(state.workspace.name)}</small><strong>${esc(current?.name||'كل الحسابات')}</strong><span>${current?'حساب Amazon · تغيير الحساب':'نظرة مجمّعة · اختيار حساب'}</span></span><svg class="scope-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button><div id="scope-options" class="scope-options" hidden><div class="scope-options-header"><strong>مساحات العمل والحسابات</strong><span>اختيارك يطبّق على كل الصفحات</span></div><input class="scope-search" type="search" placeholder="ابحث عن مساحة عمل أو حساب…" aria-label="بحث في مساحات العمل والحسابات"><div class="scope-options-list" role="menu" aria-label="مساحات العمل وحسابات Amazon">${state.workspaces.map(w=>`<section class="scope-option-group" data-search="${esc(w.name.toLowerCase())}"><div class="scope-group-label">${esc(w.name)}<span>${w.accounts.length} حساب</span></div><button type="button" role="menuitemradio" aria-checked="${w.id===state.workspace.id&&!current}" class="scope-option scope-workspace-option ${w.id===state.workspace.id&&!current?'is-selected':''}" data-workspace="${w.id}" data-account="all">${icon('layers')}<span><strong>كل الحسابات</strong><small>ملخص جميع الحسابات المرتبطة</small></span><span class="scope-check">${w.id===state.workspace.id&&!current?'✓':''}</span></button>${w.accounts.map(a=>`<button type="button" role="menuitemradio" aria-checked="${a.id===current?.id}" class="scope-option ${a.id===current?.id?'is-selected':''}" data-workspace="${w.id}" data-account="${a.id}" data-search="${esc(a.name.toLowerCase())}"><span class="scope-account-avatar ${esc(a.color)}">${esc(a.name.slice(0,1).toUpperCase())}</span><span><strong dir="auto">${esc(a.name)}</strong><small dir="ltr">${esc(a.marketplace||'Amazon')}</small></span><span class="scope-check">${a.id===current?.id?'✓':''}</span></button>`).join('')}${!w.accounts.length?'<p class="scope-no-accounts">لا توجد حسابات مرتبطة بعد</p>':''}</section>`).join('')}</div><p class="scope-no-results" hidden>لا توجد نتائج مطابقة</p></div>`;
 const trigger=root.querySelector('.scope-trigger');
 const panel=root.querySelector('.scope-options');
 const search=root.querySelector('.scope-search');
 const items=()=>[...panel.querySelectorAll('[role="menuitemradio"]')].filter(el=>!el.hidden&&!el.closest('section').hidden);
 function close(returnFocus=false){panel.hidePopover?.();panel.hidden=true;trigger.setAttribute('aria-expanded','false');if(returnFocus)trigger.focus();}
 const win=root.ownerDocument.defaultView;
 if(typeof panel.showPopover==='function')panel.setAttribute('popover','manual');
 function position(){
  if(panel.hidden)return;
  const rect=trigger.getBoundingClientRect(),width=Math.min(340,win.innerWidth-24),height=Math.max(160,win.innerHeight-24);
  panel.style.width=width+'px';panel.style.left=Math.max(12,Math.min(rect.right-width,win.innerWidth-width-12))+'px';
  panel.style.maxHeight=height+'px';
  panel.style.top=Math.max(12,Math.min(rect.bottom+8,win.innerHeight-panel.getBoundingClientRect().height-12))+'px';
 }
 function open(){panel.hidden=false;panel.showPopover?.();trigger.setAttribute('aria-expanded','true');position();search.focus();}
 trigger.onclick=()=>panel.hidden?open():close();
 panel.querySelectorAll('[data-workspace]').forEach(button=>button.onclick=()=>{close();onSelect(button.dataset.workspace,button.dataset.account);});
 search.oninput=()=>{
  const term=search.value.trim().toLowerCase();let matches=0;
  panel.querySelectorAll('.scope-option-group').forEach(group=>{
   const workspaceMatch=group.dataset.search.includes(term);
   const accounts=[...group.querySelectorAll('[data-search]')];
   accounts.forEach(a=>a.hidden=!workspaceMatch&&!a.dataset.search.includes(term));
   group.hidden=!workspaceMatch&&!accounts.some(a=>!a.hidden);
   if(!group.hidden)matches++;
  });
  panel.querySelector('.scope-no-results').hidden=matches>0;
 };
 root.onkeydown=event=>{
  if(event.key==='Escape'){if(!panel.hidden){event.preventDefault();close(true);}return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  if(event.target===search&&!['ArrowDown','ArrowUp'].includes(event.key))return;
  event.preventDefault();if(panel.hidden)open();
  const available=items();if(!available.length)return;const index=available.indexOf(document.activeElement);
  const next=event.key==='Home'?0:event.key==='End'?available.length-1:event.key==='ArrowDown'?(index+1)%available.length:index<0?available.length-1:(index-1+available.length)%available.length;
  available[next].focus();
 };
 const outside=event=>{if(!root.contains(event.target))close();};
 const blur=event=>{if(event.relatedTarget&&!root.contains(event.relatedTarget))close();};
 document.addEventListener('pointerdown',outside);root.addEventListener('focusout',blur);
 win.addEventListener('resize',position);document.addEventListener('scroll',position,true);
 return()=>{panel.hidePopover?.();document.removeEventListener('pointerdown',outside);root.removeEventListener('focusout',blur);win.removeEventListener('resize',position);document.removeEventListener('scroll',position,true);};
}
