const http=require('node:http');
const config=require('./config');
const db=require('./database/client');
const auth=require('./modules/auth/service');
const workspaces=require('./modules/workspaces/repository');
const {fail}=require('./services/http');
const store=require('./repositories/data.repository');
const modules=['auth','workspaces','reports','operations','notifications','admin','sync','sheets','events','orders','product-costs','products','search'];
const routes=modules.flatMap(name=>Object.entries(require('./modules/'+name+'/routes')).map(([key,handler])=>{const[method,path]=key.split(' '),names=[];return {method,regex:new RegExp('^'+path.replace(/:([a-z]+)/g,(_,name)=>{names.push(name);return '([^/]+)';})+'$'),names,handler};}));
const publicPaths=new Set(['/api/me','/api/login','/api/register','/api/setup','/api/logout','/api/amazon-events/ingest']);
// Unauthenticated endpoints get small bodies; report uploads need up to 20 MB after sign-in.
const MB=1024*1024,bodyLimits={'/api/amazon-events/ingest':2*MB};
const bodyLimit=pathname=>bodyLimits[pathname]||(publicPaths.has(pathname)?64*1024:20*MB);
async function body(req,max){
 const tooLarge=()=>fail(413,max>=MB?`الملف أكبر من ${max/MB} MB`:'حجم الطلب أكبر من المسموح');
 if(Number(req.headers['content-length'])>max)throw tooLarge();
 let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>max)throw tooLarge();chunks.push(chunk);}try{return chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};}catch{throw fail(400,'بيانات الطلب غير صالحة');}}
// Requests in flight and the time of the last one: background warming waits for the user.
const traffic={active:0,last:0};
function createServer(){return http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 traffic.active++;res.on('close',()=>{traffic.active--;traffic.last=Date.now();});
 try{
  const url=new URL(req.url,'http://localhost');req.query=url.searchParams;
  if(url.pathname==='/healthz'){await db.query('SELECT 1');res.writeHead(200,{'Content-Type':'application/json'});return res.end('{"ok":true,"database":"postgresql"}');}
  const route=routes.find(r=>r.method===req.method&&r.regex.test(url.pathname));if(!route)throw fail(404,'الصفحة غير موجودة');
  if(req.method!=='GET'&&req.headers.origin){let host=null;try{host=new URL(req.headers.origin).host;}catch{}if(!host||host!==req.headers.host)throw fail(403,'مصدر الطلب غير مسموح');}
  req.user=await auth.currentUser(req);
  if(!publicPaths.has(url.pathname)&&!req.user)throw fail(401,'سجّل الدخول أولًا');
  if(req.user?.pending&&!publicPaths.has(url.pathname)&&url.pathname!=='/api/password')throw fail(403,'غيّر كلمة المرور من صفحة حسابي');
  if(req.user&&!publicPaths.has(url.pathname)&&!['/api/password','/api/workspaces'].includes(url.pathname))req.scope=await workspaces.resolve(req.user,req.query);
  try{req.params=Object.fromEntries(route.names.map((name,i)=>[name,decodeURIComponent(route.regex.exec(url.pathname)[i+1])]));}catch{throw fail(400,'رابط الطلب غير صالح');}
  // Page reads may show the calculation from moments ago while a newer one builds (never after a change made
  // here; see data.repository derived).
  const input=req.method==='GET'?{}:await body(req,bodyLimit(url.pathname)),run=()=>route.handler(req,input);
  const result=req.method==='GET'?await store.readStale(run):await run();
  if(result?.cookie){res.setHeader('Set-Cookie',result.cookie);delete result.cookie;}
  if(result?.download){const d=result.download;res.writeHead(200,{'Content-Type':d.type,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(d.filename)}`});return res.end(d.text);}
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(result??{ok:true}));
 }catch(e){const status=e.status||(e.code==='23505'?409:500);if(status===500)console.error('Request failed',req.method,req.url,e.code||e.name,e.message);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8',...(e.retryAfter?{'Retry-After':String(e.retryAfter)}:{})});res.end(JSON.stringify({error:status===500?'تعذّر تنفيذ الطلب؛ راجع سجل الخادم':status===409&&!e.status?'القيمة موجودة بالفعل':e.message}));}
 });}
if(require.main===module){
 const server=createServer();
 (async()=>{
  const names=(await db.query('SELECT name FROM amazon_accounts WHERE workspace_id=$1 ORDER BY name',[config.defaultWorkspaceId])).rows.map(row=>row.name);
  if(names.length)await require('./repositories/data.repository').derived(names);
  server.listen(config.port,config.host,()=>console.log('API listening on '+config.port+'; initial data ready'));
  // Rebuild in the background as soon as data changes, so no page request waits for the calculation.
  let warmed=null,busy=false,cleaned=0;
  const revision=async()=>(await db.query('SELECT version FROM data_revision WHERE id=1')).rows[0].version;
  // Each step is small; before each one the warmer lets any waiting page request go first, and it starts over
  // when the data changes again (the work it was doing is already stale).
  const pause=()=>new Promise(r=>setTimeout(r,100));
  const step=async(version,work)=>{await new Promise(r=>setImmediate(r));while(traffic.active>0||Date.now()-traffic.last<500)await pause();if(await revision()!==version)throw Object.assign(new Error('stale'),{stale:true});const started=Date.now();await work();const took=Date.now()-started;if(took>5000)console.log('Slow background step',took+'ms',String(work).slice(6,90));};
  const warm=async()=>{
   if(busy)return;busy=true;
   try{
    const version=await revision();
    if(version!==warmed){
     const groups=(await db.query('SELECT workspace_id,array_agg(name ORDER BY name) AS names FROM amazon_accounts GROUP BY workspace_id')).rows;
     // Prepare what the browser asks for first, in the order people open it: the overview, then the main lists.
     const workspacesRepo=require('./modules/workspaces/repository'),views=require('./modules/reports/routes'),owner={id:0,role:'owner',canDashboard:true};
     const today=new Date().toISOString().slice(0,10),monthStart=today.slice(0,8)+'01';
     const view=(scope,name,params)=>views['GET /api/views/:name']({params:{name},scope,user:owner,query:new URLSearchParams(params)});
     const first=q=>({page:'1',pageSize:'50',meta:'1',q,filters:'{"match":"all","rules":[]}',sort:'',dir:'asc',charts:'0'});
     for(const g of groups){
      const accounts=(await db.query('SELECT id FROM amazon_accounts WHERE workspace_id=$1 ORDER BY name',[g.workspace_id])).rows.map(r=>r.id);
      for(const account of ['all',...accounts]){
       const scope=await workspacesRepo.resolve(owner,new URLSearchParams({workspace:g.workspace_id,account}));
       await step(version,()=>store.derived(scope.names));
       await step(version,()=>views['GET /api/overview']({scope,user:owner,query:new URLSearchParams({from:monthStart,to:today})}));
       await step(version,()=>view(scope,'orders',{filters:JSON.stringify({match:'all',rules:[{field:'date',op:'between',value:monthStart,to:today}]}),meta:'0',pageSize:'10'}));
       for(const name of ['orders','inventory','shipments','returns','reimbursements','refunds','ledger','transactions'])await step(version,()=>view(scope,name,first('')));
       await step(version,()=>require('./modules/search/routes')['GET /api/search']({scope,query:new URLSearchParams({q:'~warm~'})}));
       // Search index of the two lists people search most; the others build on their first search.
       for(const name of ['orders','inventory'])await step(version,()=>view(scope,name,first('~warm~')));
      }
     }
     warmed=version;
    }
    if(Date.now()-cleaned>3600000){await db.query("DELETE FROM rows_changes WHERE changed_at<now()-interval '2 days'");cleaned=Date.now();}
   }catch(error){if(!error.stale)console.error('Background refresh failed:',error.message);}finally{busy=false;}
  };
  setInterval(warm,10000).unref();
 })().catch(error=>{console.error('API startup failed',error.code||error.name);process.exit(1);});
 for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>server.close(async()=>{await db.pool.end();process.exit(0);}));
}
module.exports={createServer};


