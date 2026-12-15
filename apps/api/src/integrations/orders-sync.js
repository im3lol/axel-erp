const db=require('../database/client');
const store=require('../repositories/data.repository');
const {normalizeOrder}=require('@axel/domain/src/orders-api');
const {applyPage}=require('./orders-store');
const freshness=require('../services/source-freshness');
const INTERVAL=300000,OVERLAP=600000,INITIAL_DAYS=7;
const MARKETPLACE='ARBP9OOSHTCHU';
function windowFor(state,now){
 if(state.window_start&&state.window_end&&state.next_token&&now-Date.parse(state.window_started_at)<23*3600000)return {start:state.window_start,end:state.window_end,token:state.next_token,seen:store.parse(state.seen_tokens)};
 const end=new Date(now-180000).toISOString(),start=new Date(state.cursor_at?Date.parse(state.cursor_at)-OVERLAP:now-INITIAL_DAYS*86400000).toISOString();
 return {start,end,token:null,seen:[]};
}
async function step(account,request,now=Date.now()){
 let changed=false;
 const result=await db.transaction(async()=>{
  const lock=(await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked',['orders-api:'+account.id])).rows[0];if(!lock.locked)return {skipped:true};
  await db.query('INSERT INTO amazon_orders_sync(account_id) VALUES($1) ON CONFLICT DO NOTHING',[account.id]);
  const state=(await db.query('SELECT * FROM amazon_orders_sync WHERE account_id=$1 FOR UPDATE',[account.id])).rows[0];
  if(Date.parse(state.next_run_at)>now)return {skipped:true};
  const rate=Number(state.rate),tokens=Math.min(20,Number(state.tokens)+Math.max(0,now-Date.parse(state.token_at))/1000*rate);
  if(tokens<1){await db.query('UPDATE amazon_orders_sync SET next_run_at=$2 WHERE account_id=$1',[account.id,new Date(now+(1-tokens)/rate*1000).toISOString()]);return {skipped:true};}
  const window=windowFor(state,now),params=new URLSearchParams({marketplaceIds:MARKETPLACE,lastUpdatedAfter:window.start,lastUpdatedBefore:window.end,maxResultsPerPage:'100',includedData:'PROCEEDS,FULFILLMENT,PROMOTION,CANCELLATION'});
  if(window.token)params.set('paginationToken',window.token);
  await db.query('UPDATE amazon_orders_sync SET tokens=$2,token_at=$3,last_attempt=$3 WHERE account_id=$1',[account.id,tokens-1,new Date(now).toISOString()]);
  try{
   if(!['Amazon.eg','ARBP9OOSHTCHU','EG'].includes(account.marketplace))throw Error('سوق الحساب غير مدعوم في دورة EGP الحالية');
   const response=await request('/orders/2026-01-01/orders?'+params);
   const body=await response.json();
   if(!response.ok){const err=Error('Orders API: HTTP '+response.status+' '+(body.errors?.[0]?.code||''));err.httpStatus=response.status;err.retryAfter=Number(response.headers.get('retry-after'));throw err;}
   const headerRate=Number(response.headers.get('x-amzn-RateLimit-Limit'));
   if(headerRate>0)await db.query('UPDATE amazon_orders_sync SET rate=$2 WHERE account_id=$1',[account.id,Math.min(headerRate,0.0056)]);
   if(!Array.isArray(body.orders)||body.orders.length>100)throw Error('شكل صفحة Orders API غير متوقع');
   const next=body.pagination?.nextToken||null;
   if(next&&(typeof next!=='string'||window.seen.includes(next)||next===window.token))throw Error('تكررت صفحة Orders API؛ لم يتم تحريك نقطة الاستكمال');
   const normalized=body.orders.map(order=>normalizeOrder(order,account.name,MARKETPLACE));
   const ids=normalized.map(lines=>lines[0]['amazon-order-id']);if(new Set(ids).size!==ids.length)throw Error('طلبات مكررة داخل صفحة API');
   // A failed page must roll back its rows, notices and checkpoint together.
   await db.query('SAVEPOINT orders_page');
   let stats;try{const pending=(await db.query('SELECT payload FROM amazon_order_snapshots WHERE account_id=$1 AND error IS NOT NULL ORDER BY updated_at LIMIT 20',[account.id])).rows.map(r=>store.parse(r.payload)).filter(lines=>!ids.includes(lines[0]['amazon-order-id']));stats=await applyPage(account,[...pending,...normalized]);}catch(e){await db.query('ROLLBACK TO SAVEPOINT orders_page');throw e;}
   const reviews=Number((await db.query('SELECT count(*) AS n FROM amazon_order_snapshots WHERE account_id=$1 AND error IS NOT NULL',[account.id])).rows[0].n);
   await db.query(`UPDATE amazon_orders_sync SET cursor_at=CASE WHEN $2::text IS NULL THEN $3::timestamptz ELSE cursor_at END,window_start=$4,window_end=$3,next_token=$2,window_started_at=CASE WHEN $5::boolean THEN window_started_at ELSE $6::timestamptz END,seen_tokens=$7::jsonb,next_run_at=$8,last_success=CASE WHEN $2::text IS NULL THEN $6::timestamptz ELSE last_success END,status=$9,error=$10,stats=$11::jsonb WHERE account_id=$1`,[account.id,next,window.end,window.start,!!window.token,new Date(now).toISOString(),JSON.stringify(next?[...window.seen,next]:[]),new Date(now+(next?1000:INTERVAL)).toISOString(),reviews?'review':next?'catching_up':'current',reviews?'توجد '+reviews+' طلبات تحتاج مراجعة المطابقة':null,JSON.stringify(stats)]);
   if(!next)await freshness.record(account.name,'orders',!reviews);
   changed=stats.added+stats.updated>0;
   return {...stats,complete:!next,reviews};
  }catch(error){
   const delay=Math.max(INTERVAL,Number(error.retryAfter||0)*1000);
   await db.query(`UPDATE amazon_orders_sync SET status='failed',error=$2,next_run_at=$3,next_token=CASE WHEN $4::boolean THEN NULL ELSE next_token END WHERE account_id=$1`,[account.id,String(error.message).slice(0,500),new Date(now+delay).toISOString(),error.httpStatus===400]);
   await freshness.record(account.name,'orders',false);
   if(state.error!==error.message)await store.notify(account.name,'sync-error','تعذّر تحديث الطلبات المباشر',{message:error.message},account.workspace_id);
   return {error:error.message};
  }
 });
 if(changed){store.invalidate();await store.freezeOrderCosts();await store.refreshSummaries();}
 return result;
}
async function run(){
 const amazon=require('./amazon'),credentials=(await amazon.readAccounts()).filter(a=>a.ready);
 const accounts=(await db.query('SELECT id,name,marketplace,workspace_id FROM amazon_accounts ORDER BY id')).rows;
 const results=[];
 for(const account of accounts){const credential=credentials.find(c=>c.name===account.name);let changed=false;if(credential){const request=url=>amazon.ordersRequest(credential,url);const result=await step(account,request);changed=(result.added||0)+(result.updated||0)>0;results.push({account:account.name,...result});await refreshMissing(account,request);}
  // Only when orders changed (or every 15 minutes at most): the check is cheap now (partial index), but needless.
  if(changed||Date.now()-(replacementChecks.get(account.id)||0)>15*60000){replacementChecks.set(account.id,Date.now());try{await notifyReplacements(account);}catch(e){console.error('Replacement notifications:',account.name,e.message);}}}
 return results;
}
const replacementChecks=new Map();
// One notification per free replacement order Amazon created: it names the original (returned) order and the new
// order sent to the customer, and opens the returns list on the original order.
async function notifyReplacements(account){
 // The WHERE matches the partial index rows_order_replacements, so only replacement orders are read.
 const rows=(await db.query(`SELECT DISTINCT r.data->>'amazon-order-id' AS replacement,r.data->>'replacement-of' AS original FROM rows r
  WHERE r.kind='orders' AND coalesce(r.data->>'replacement-of','')<>'' AND r.account_id=$1
  AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.kind='returns' AND n.account_id=$1 AND n.detail::jsonb->>'replacementOrderId'=r.data->>'amazon-order-id')`,[account.id])).rows;
 for(const r of rows){
  const returned=(await db.query("SELECT 1 FROM rows WHERE kind='returns' AND account_id=$1 AND data->>'order-id'=$2 LIMIT 1",[account.id,r.original])).rowCount>0;
  await store.notify(account.name,'returns','استبدال: الطلب '+r.original+' اتبعت له طلب بديل '+r.replacement+(returned?' (المنتج الأصلي رجع)':' (المنتج الأصلي لسه ما رجعش)'),{orderId:r.original,replacementOrderId:r.replacement},account.workspace_id);
 }
 return rows.length;
}
async function refreshMissing(account,request){
 let changed=false;
 await db.transaction(async()=>{
  if(!(await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked',['orders-api:'+account.id])).rows[0].locked)return;
  const pending=(await db.query('SELECT order_id FROM amazon_order_snapshots WHERE account_id=$1 AND detail_after<=now() ORDER BY detail_after LIMIT 1 FOR UPDATE SKIP LOCKED',[account.id])).rows[0];if(!pending)return;
  // One detail call per account per loop; the retry timestamp survives restarts.
  await db.query("UPDATE amazon_order_snapshots SET detail_after=now()+interval '15 minutes' WHERE account_id=$1 AND order_id=$2",[account.id,pending.order_id]);
  try{
   const response=await request('/orders/2026-01-01/orders/'+encodeURIComponent(pending.order_id)+'?includedData=PROCEEDS,FULFILLMENT,PROMOTION,CANCELLATION');
   if(!response.ok)return;
   const body=await response.json();if(body.order?.orderId!==pending.order_id)throw Error('تفاصيل طلب لا تطابق المرجع المطلوب');
   const lines=normalizeOrder(body.order,account.name,MARKETPLACE);
   await db.query('SAVEPOINT order_detail');
   try{const stats=await applyPage(account,[lines]);changed=stats.added+stats.updated>0;}catch(e){await db.query('ROLLBACK TO SAVEPOINT order_detail');throw e;}
  }catch(e){console.error('Orders detail retry:',account.name,e.message);}
 });
 if(changed){store.invalidate();await store.freezeOrderCosts();await store.refreshSummaries();}
}
module.exports={step,run,windowFor,refreshMissing,notifyReplacements};
