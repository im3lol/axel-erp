import{api,esc,state}from'../core.js';
// Search the whole system from the top bar: order ids, SKUs, ASINs, product names, shipments, reimbursements.
// Ctrl+K or "/" focuses it; arrows move through results; Enter opens the selected (or first) result.
export function mountGlobalSearch(root){
 root.innerHTML='<div class="global-search" role="search"><input type="search" class="form-control" data-global-search placeholder="ابحث برقم طلب، SKU، ASIN أو اسم منتج…  (Ctrl+K)" aria-label="بحث في كل السيستم" autocomplete="off" aria-autocomplete="list" aria-controls="global-search-results" aria-expanded="false"><div class="global-search-results" id="global-search-results" role="listbox" hidden></div></div>';
 const input=root.querySelector('[data-global-search]'),list=root.querySelector('.global-search-results');
 let timer=null,sequence=0,items=[],active=-1,controller=null;
 const close=()=>{list.hidden=true;input.setAttribute('aria-expanded','false');active=-1;};
 const open=href=>{close();input.blur();location.hash=href;};
 const paint=()=>list.querySelectorAll('[data-result]').forEach((el,i)=>{el.classList.toggle('is-active',i===active);el.setAttribute('aria-selected',String(i===active));if(i===active)el.scrollIntoView?.({block:'nearest'});});
 function render(data){
  items=data.groups.flatMap(g=>g.items);active=items.length?0:-1;
  list.innerHTML=data.groups.length?data.groups.map(g=>`<div class="global-search-group"><span>${esc(g.label)}</span>${g.items.map(item=>`<a role="option" href="${esc(item.href)}" data-result="${items.indexOf(item)}"><strong><bdi dir="auto">${esc(item.title)}</bdi></strong><small>${esc(item.subtitle)}</small>${item.detail?`<em>${esc(item.detail.slice(0,90))}</em>`:''}</a>`).join('')}</div>`).join(''):`<p class="global-search-empty">لا توجد نتائج لـ «${esc(data.q)}» في ${esc(state.account?.name||'كل الحسابات')}</p>`;
  list.hidden=false;input.setAttribute('aria-expanded','true');paint();
  list.querySelectorAll('[data-result]').forEach(a=>a.onclick=event=>{event.preventDefault();open(items[+a.dataset.result].href);});
 }
 async function search(){
  const q=input.value.trim(),current=++sequence;controller?.abort();
  if(q.length<2){close();return;}
  controller=new AbortController();
  list.hidden=false;list.innerHTML='<p class="global-search-empty">جاري البحث…</p>';
  try{const data=await api('/api/search?'+new URLSearchParams({q}),undefined,true,{signal:controller.signal});if(current===sequence&&document.activeElement===input)render(data);}
  catch(error){if(error.name!=='AbortError'&&current===sequence)list.innerHTML='<p class="global-search-empty">تعذّر البحث؛ حاول مرة أخرى</p>';}
 }
 input.oninput=()=>{clearTimeout(timer);timer=setTimeout(search,200);};
 input.onfocus=()=>{if(items.length&&input.value.trim().length>=2){list.hidden=false;input.setAttribute('aria-expanded','true');}};
 input.onkeydown=event=>{
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){if(!items.length)return;event.preventDefault();active=(active+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;paint();}
  else if(event.key==='Enter'){event.preventDefault();clearTimeout(timer);if(items[active])open(items[active].href);else void search();}
  else if(event.key==='Escape'){close();input.blur();}
 };
 const outside=event=>{if(!root.contains(event.target))close();};
 const shortcut=event=>{const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)||document.activeElement?.isContentEditable;if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'||!typing&&event.key==='/'){event.preventDefault();input.focus();input.select();}};
 document.addEventListener('pointerdown',outside);document.addEventListener('keydown',shortcut);
 return {dispose:()=>{clearTimeout(timer);controller?.abort();document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',shortcut);}};
}
