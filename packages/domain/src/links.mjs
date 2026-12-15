// Human-readable app links, shared by the web app and tests.
//   #orders?ws=axel&account=novena&filters=date:2026-11-01..2026-11-15;sku=ABC;stock:gt:0
// Old links (workspace=<uuid>&account=<uuid>&filters=<JSON>) are still read, and rewritten to this form.
// Only characters the browser shows as-is in the address bar are used ('<', '>' and spaces are avoided).

const FIELD=/^[A-Za-z_][A-Za-z0-9_]*$/;
// Inside a filter value: escape only the separators of this syntax.
const escapeValue=v=>String(v??'').replace(/[%;|]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0'));
const unescapeValue=v=>{try{return decodeURIComponent(v);}catch{return v;}};
const WORD={ne:'ne',gt:'gt',gte:'gte',lt:'lt',lte:'lte',contains:'has',notContains:'hasnot',startsWith:'starts',endsWith:'ends',in:'in',notIn:'notin'};
const FROM_WORD=Object.fromEntries(Object.entries(WORD).map(([op,word])=>[word,op]));

export function formatFilters(filters){
 if(!filters||!Array.isArray(filters.rules)||!filters.rules.length)return '';
 const tokens=[];
 for(const rule of filters.rules){
  const field=String(rule?.field||'');if(!FIELD.test(field))return null;
  const list=Array.isArray(rule.value)?rule.value:[rule.value];
  if(rule.op==='eq')tokens.push(field+'='+escapeValue(rule.value));
  else if(rule.op==='between')tokens.push(field+':'+escapeValue(rule.value)+'..'+escapeValue(rule.to));
  else if(rule.op==='empty')tokens.push(field+':empty');
  else if(rule.op==='notEmpty')tokens.push(field+':filled');
  else if(WORD[rule.op])tokens.push(field+':'+WORD[rule.op]+':'+list.map(escapeValue).join('|'));
  else return null;
 }
 return (filters.match==='any'?'any:':'')+tokens.join(';');
}

export function parseFilters(text){
 let s=String(text||'').trim();if(!s)return {match:'all',rules:[]};
 let match='all';if(s.startsWith('any:')){match='any';s=s.slice(4);}
 const rules=[];
 for(const token of s.split(';').filter(Boolean)){
  const eq=/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(token);
  if(eq){rules.push({field:eq[1],op:'eq',value:unescapeValue(eq[2])});continue;}
  const named=/^([A-Za-z_][A-Za-z0-9_]*):(.*)$/s.exec(token);if(!named)return null;
  const [,field,rest]=named;
  if(rest==='empty'){rules.push({field,op:'empty'});continue;}
  if(rest==='filled'){rules.push({field,op:'notEmpty'});continue;}
  const worded=/^([a-z]+):(.*)$/s.exec(rest);
  if(worded&&FROM_WORD[worded[1]]){const op=FROM_WORD[worded[1]],values=worded[2].split('|').map(unescapeValue);rules.push({field,op,value:['in','notIn'].includes(op)?values:values[0]});continue;}
  const range=/^(.*)\.\.(.*)$/s.exec(rest);
  if(range){rules.push({field,op:'between',value:unescapeValue(range[1]),to:unescapeValue(range[2])});continue;}
  return null;
 }
 return {match,rules};
}

const slug=name=>String(name||'').trim().toLowerCase().replace(/\s+/g,'-');
function findWorkspace(ctx,value){const all=ctx?.workspaces||[];return all.find(w=>w.id===value)||all.find(w=>w.slug&&w.slug===value)||null;}
function findAccount(workspace,value){const all=workspace?.accounts||[];if(!value||value==='all')return null;const byId=all.find(a=>a.id===value);if(byId)return byId;const named=all.filter(a=>slug(a.name)===String(value).toLowerCase());return named.length===1?named[0]:null;}
// Encode for the address bar: only what would break the query string.
const urlValue=v=>String(v).replace(/[%&#+\s"`<>]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase().padStart(2,'0'));

// Any app hash → the readable form. Unknown workspaces/accounts and unreadable filters are kept as they were.
export function prettyHash(hash,ctx){
 const raw=String(hash||'');if(!raw.startsWith('#'))return raw;
 const q=raw.indexOf('?'),page=q<0?raw.slice(1):raw.slice(1,q);if(q<0)return raw;
 const params=new URLSearchParams(raw.slice(q+1)),out=[];
 const workspace=findWorkspace(ctx,params.get('workspace')??params.get('ws'));
 const wsValue=workspace?.slug||params.get('ws')||params.get('workspace');
 if(wsValue)out.push(['ws',wsValue]);
 const accountRaw=params.get('account');
 if(accountRaw&&accountRaw!=='all'){const account=findAccount(workspace,accountRaw);out.push(['account',account?slug(account.name):accountRaw]);}
 for(const[key,value]of params){
  if(['workspace','ws','account'].includes(key))continue;
  if(key==='filters'){let readable=value;try{const parsed=JSON.parse(value);const text=formatFilters(parsed);if(text!==null)readable=text;}catch{}if(readable)out.push(['filters',readable]);continue;}
  out.push([key,value]);
 }
 return '#'+page+(out.length?'?'+out.map(([k,v])=>k+'='+urlValue(v)).join('&'):'');
}

// The query of any app hash → internal values: workspace id, account id or 'all', filters as JSON.
export function canonicalParams(search,ctx){
 const params=new URLSearchParams(String(search||'').replace(/^\?/,''));
 const wsValue=params.get('workspace')??params.get('ws');
 const workspace=findWorkspace(ctx,wsValue);
 const out=new URLSearchParams();
 if(wsValue)out.set('workspace',workspace?.id||wsValue);
 const accountRaw=params.get('account');
 if(accountRaw)out.set('account',accountRaw==='all'?'all':findAccount(workspace,accountRaw)?.id||accountRaw);
 else if(wsValue)out.set('account','all');
 for(const[key,value]of params){
  if(['workspace','ws','account'].includes(key))continue;
  if(key==='filters'&&!value.trim().startsWith('{')){const parsed=parseFilters(value);out.set('filters',parsed?JSON.stringify(parsed):value);continue;}
  out.append(key,value);
 }
 return out;
}
