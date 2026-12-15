export function mountMobileNavigation({sidebar,main,toggle,overlay,closeButton,window:win=window,document:doc=document}){
 const media=win.matchMedia?.('(max-width: 800px)')||{matches:false};let opened=false;
 toggle.setAttribute('aria-controls',sidebar.id);toggle.setAttribute('aria-expanded','false');
 function visible(el){
  if(el.closest('[hidden],[inert]')||el.matches(':disabled'))return false;
  for(let node=el;node&&node!==sidebar;node=node.parentElement){const style=win.getComputedStyle(node);if(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse')return false;if(node.tagName==='DETAILS'&&!node.open&&!node.querySelector(':scope > summary')?.contains(el))return false;}
  return true;
 }
 function focusable(){return [...sidebar.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex]')].filter(el=>!el.disabled&&(el.tabIndex>=0||el.tagName==='SUMMARY'&&!el.hasAttribute('tabindex'))&&visible(el));}
 function paint(){
  const modal=opened&&media.matches;doc.body.classList.toggle('sidebar-open',modal);toggle.setAttribute('aria-expanded',String(modal));toggle.setAttribute('aria-label',modal?'إغلاق القائمة':'فتح القائمة');sidebar.inert=media.matches&&!modal;main.inert=modal;
  if(modal){sidebar.setAttribute('role','dialog');sidebar.setAttribute('aria-modal','true');}else{sidebar.removeAttribute('role');sidebar.removeAttribute('aria-modal');}
 }
 function close(restoreFocus=true){const wasOpen=opened;opened=false;paint();if(restoreFocus&&wasOpen&&media.matches)toggle.focus();}
 function open(){if(!media.matches)return;opened=true;paint();(focusable()[0]||sidebar).focus();}
 const key=event=>{if(!opened||!media.matches||event.defaultPrevented)return;if(event.key==='Escape'){event.preventDefault();close();return;}if(event.key!=='Tab')return;const list=focusable(),first=list[0],last=list.at(-1);if(!first){event.preventDefault();sidebar.focus();return;}if(event.shiftKey&&(doc.activeElement===first||!sidebar.contains(doc.activeElement))){event.preventDefault();last.focus();}else if(!event.shiftKey&&(doc.activeElement===last||!sidebar.contains(doc.activeElement))){event.preventDefault();first.focus();}};
 const containFocus=event=>{if(opened&&media.matches&&!sidebar.contains(event.target)&&!doc.querySelector('dialog[open]'))(focusable()[0]||sidebar).focus();};
 const links=event=>{if(event.target.closest('a[href^="#"]'))close(false);};
 const change=()=>{const inside=sidebar.contains(doc.activeElement),onToggle=doc.activeElement===toggle;opened=false;paint();if(media.matches&&inside)toggle.focus();else if(!media.matches&&(onToggle||doc.activeElement===closeButton))(sidebar.querySelector('[aria-current="page"]')||focusable().find(el=>el!==closeButton)||sidebar).focus();};
 toggle.onclick=()=>opened?close():open();overlay.onclick=()=>close();closeButton.onclick=()=>close();sidebar.addEventListener('click',links);doc.addEventListener('keydown',key);doc.addEventListener('focusin',containFocus);media.addEventListener?.('change',change);paint();
 return{close,dispose(){opened=false;paint();sidebar.inert=false;main.inert=false;sidebar.removeEventListener('click',links);doc.removeEventListener('keydown',key);doc.removeEventListener('focusin',containFocus);media.removeEventListener?.('change',change);}};
}
