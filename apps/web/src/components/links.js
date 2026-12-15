// Readable links everywhere: every app link and the address bar use #page?ws=axel&account=novena&filters=…
// Pages read the address through routeParams(), which accepts the readable and the old (id / JSON) form alike.
import{prettyHash,canonicalParams}from'./links-core.js';
import{state}from'../core.js';
const ctx=()=>({workspaces:state.workspaces||[]});
export const pretty=hash=>prettyHash(hash,ctx());
export const routeParams=()=>canonicalParams(location.hash.split('?')[1]||'',ctx());
const prettifyUrl=url=>{
 if(typeof url!=='string')return url;
 const i=url.indexOf('#');if(i<0)return url;
 return url.slice(0,i)+pretty(url.slice(i));
};
let installed=false;
export function installReadableLinks(){
 if(installed||typeof window==='undefined'||!window.history)return;installed=true;
 const h=window.history;
 // Any code that writes the address bar writes the readable form.
 for(const method of ['replaceState','pushState']){const original=h[method].bind(h);h[method]=(data,title,url)=>original(data,title,prettifyUrl(url));}
 // Links rendered anywhere (including links built by the server) are shown readable.
 const fix=root=>{for(const a of root.querySelectorAll?root.querySelectorAll('a[href^="#"]'):[]){const href=a.getAttribute('href'),better=pretty(href);if(better!==href)a.setAttribute('href',better);}};
 if(typeof MutationObserver!=='undefined')new MutationObserver(records=>{for(const r of records){if(r.type==='attributes'){if(r.target.matches?.('a[href^="#"]'))fix(r.target.parentNode||r.target);}else for(const node of r.addedNodes)if(node.nodeType===1){if(node.matches('a[href^="#"]')){const href=node.getAttribute('href'),better=pretty(href);if(better!==href)node.setAttribute('href',better);}fix(node);}}}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['href']});
}
// Rewrite the current address to the readable form (old links, links typed by hand).
export function tidyAddress(){if(typeof window==='undefined'||!window.history)return;const better=pretty(location.hash);if(better!==location.hash)window.history.replaceState(window.history.state,'',location.pathname+location.search+better);}
