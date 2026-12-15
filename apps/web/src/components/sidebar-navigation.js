import {groups,icon} from '../navigation.js';
import {esc} from '../core.js';

export function mountSidebarNavigation(root,{user,storage=localStorage}){
 const key='axel.navigation.v1:'+user.id;
 let expanded={};try{const saved=JSON.parse(storage.getItem(key));if(saved&&typeof saved==='object'&&!Array.isArray(saved))expanded=saved;}catch{}
 const available=groups.map((group,index)=>({...group,id:'group-'+index})).filter(group=>!group.finance||user.canDashboard).map(group=>({...group,items:group.items.filter(item=>item[3]!=='owner'||user.role==='owner')}));
 const frequent=['overview','inventory','orders','notifications'];
 const link=([id,label,shape])=>`<a href="#${id}" data-nav="${id}" class="ax-nav">${icon(shape)}<span>${esc(label)}</span>${id==='notifications'?'<span id="notification-count" class="badge bg-red ms-auto d-none"></span>':''}</a>`;
 root.setAttribute('aria-label','صفحات النظام');
 root.innerHTML=`<div class="nav-quick"><div class="nav-group">العمل اليومي</div>${frequent.map(id=>available.flatMap(group=>group.items).find(item=>item[0]===id)).filter(Boolean).map(link).join('')}</div>`+available.map(group=>{
  const items=group.items.filter(item=>!frequent.includes(item[0]));if(!items.length)return '';
  return `<section class="nav-section"><button type="button" class="nav-section-toggle" data-nav-group="${group.id}" aria-expanded="${expanded[group.id]===true}" aria-controls="nav-panel-${group.id}"><span>${esc(group.label)}</span><span class="nav-section-chevron" aria-hidden="true">⌄</span></button><div id="nav-panel-${group.id}" ${expanded[group.id]===true?'':'hidden'}>${items.map(link).join('')}</div></section>`;
 }).join('');
 function show(button,open){button.setAttribute('aria-expanded',String(open));root.querySelector('#'+button.getAttribute('aria-controls')).hidden=!open;}
 root.querySelectorAll('[data-nav-group]').forEach(button=>button.onclick=()=>{const open=button.getAttribute('aria-expanded')!=='true';show(button,open);expanded[button.dataset.navGroup]=open;try{storage.setItem(key,JSON.stringify(expanded));}catch{}});
 return {setActive(route){
  root.querySelectorAll('[data-nav]').forEach(link=>{const active=link.dataset.nav===route;link.classList.toggle('active',active);if(active)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');});
  root.querySelectorAll('.nav-section').forEach(section=>{const active=!!section.querySelector('[aria-current="page"]');section.classList.toggle('has-active',active);if(active)show(section.querySelector('[data-nav-group]'),true);});
 }};
}
