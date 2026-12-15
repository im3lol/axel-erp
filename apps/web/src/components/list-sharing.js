import{parseFilters}from'./links-core.js';
const pageSizes=[10,25,50,100,200];
export const listRoute=name=>['sync-jobs','sync-logs'].includes(name)?'sync':name;
export function shareUrl(href,location,configuredOrigin=''){
 let origin=location.origin;
 if(['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&configuredOrigin){try{const configured=new URL(configuredOrigin);if(['http:','https:'].includes(configured.protocol)&&!configured.username&&!configured.password)origin=configured.origin;}catch{}}
 return origin+location.pathname+href;
}
export function readSharedView(params,name){
 if(params.get('view')!=='1'||params.get('table')!==name)return null;
 const invalid=()=>{throw Error('إعدادات رابط العرض غير صالحة؛ افتح الجدول بدون الرابط.');};
 const raw=params.get('filters')||'{"match":"all","rules":[]}';if(raw.length>16000)invalid();
 // Shared links carry readable filters (sku=ABC;stock:gt:0); older links carry JSON.
 let filters;try{filters=raw.trim().startsWith('{')?JSON.parse(raw):parseFilters(raw);}catch{invalid();}
 if(!filters||!['all','any'].includes(filters.match)||!Array.isArray(filters.rules)||filters.rules.length>20)invalid();
 const q=params.get('q')||'';if(q.length>500)invalid();
 const integer=(key,fallback,max)=>{const raw=params.get(key);if(raw===null)return fallback;const n=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<1||n>max)invalid();return n;};
 const page=integer('page',1,100000),pageSize=integer('pageSize',50,200),sort=params.get('sort')||'',dir=params.get('dir')||'asc',bucket=params.get('bucket')||'auto';
 if(!pageSizes.includes(pageSize)||!['asc','desc'].includes(dir)||!['auto','day','week','month'].includes(bucket)||sort.length>100)invalid();
 return {model:{q,filters},page,pageSize,sort,dir,bucket};
}
export function sharedViewHref({name,workspace,account='all',model,page,pageSize,sort,dir,bucket,extra={}}){
 const params=new URLSearchParams({workspace,account,view:'1',table:name,q:model.q,filters:JSON.stringify(model.filters),page:String(page),pageSize:String(pageSize),sort,dir,bucket});
 for(const key of ['from','to','report','metric','notification'])if(extra[key]!=null)params.set(key,String(extra[key]));
 return '#'+listRoute(name)+'?'+params;
}
