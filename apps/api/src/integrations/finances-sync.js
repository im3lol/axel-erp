// Finances API v2024-06-19 listTransactions, one page per step, with a durable checkpoint.
// Incremental windows overlap by an hour; once a day the last 30 days are re-read so DEFERRED -> RELEASED
// status changes on already-seen transactions are picked up.
const db=require('../database/client');
const store=require('../repositories/data.repository');
const freshness=require('../services/source-freshness');
const {normalizeTransaction}=require('@axel/domain/src/finances-api');
const MARKETPLACE='ARBP9OOSHTCHU';
const INTERVAL=15*60000,PAGE_GAP=2500,OVERLAP=3600000,FULL_DAYS=30,FULL_EVERY=86400000;
function windowFor(state,now){
 if(state.next_token&&state.window_start&&state.window_end)return {start:new Date(state.window_start).toISOString(),end:new Date(state.window_end).toISOString(),token:state.next_token,full:state.window_full,seen:store.parse(state.seen_tokens)||[]};
 const full=!state.cursor_at||!state.last_full_at||now-Date.parse(state.last_full_at)>=FULL_EVERY;
 // Amazon requires both bounds to be more than two minutes in the past.
 const end=new Date(now-180000).toISOString(),start=new Date(full?now-FULL_DAYS*86400000:Date.parse(state.cursor_at)-OVERLAP).toISOString();
 return {start,end,token:null,full,seen:[]};
}
async function save(account,records){
 if(!records.length)return 0;
 const rows=records.map(({tx,rec})=>({transaction_id:rec.transactionId,order_id:rec.orderId,transaction_type:rec.type||'Unknown',status:rec.status,posted_at:rec.postedAt,total:rec.total,currency:rec.currency,record:rec,payload:tx}));
 const result=await db.query(`INSERT INTO amazon_finance_transactions(account_id,workspace_id,transaction_id,order_id,transaction_type,status,posted_at,total,currency,record,payload)
  SELECT $1,$2,r.transaction_id,r.order_id,r.transaction_type,r.status,r.posted_at,r.total,r.currency,r.record,r.payload FROM jsonb_to_recordset($3::jsonb) AS r(transaction_id text,order_id text,transaction_type text,status text,posted_at timestamptz,total numeric,currency text,record jsonb,payload jsonb)
  ON CONFLICT(account_id,transaction_id) DO UPDATE SET order_id=excluded.order_id,transaction_type=excluded.transaction_type,status=excluded.status,posted_at=excluded.posted_at,total=excluded.total,currency=excluded.currency,record=excluded.record,payload=excluded.payload,updated_at=now()
  WHERE amazon_finance_transactions.payload IS DISTINCT FROM excluded.payload RETURNING transaction_id`,[account.id,account.workspace_id,JSON.stringify(rows)]);
 return result.rowCount;
}
async function step(account,request,now=Date.now()){
 return db.transaction(async()=>{
  if(!(await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked',['finances-api:'+account.id])).rows[0].locked)return {skipped:true};
  await db.query('INSERT INTO amazon_finance_sync(account_id) VALUES($1) ON CONFLICT DO NOTHING',[account.id]);
  const state=(await db.query('SELECT * FROM amazon_finance_sync WHERE account_id=$1 FOR UPDATE',[account.id])).rows[0];
  if(Date.parse(state.next_run_at)>now)return {skipped:true};
  const window=windowFor(state,now),params=new URLSearchParams({postedAfter:window.start,postedBefore:window.end,marketplaceId:MARKETPLACE});
  if(window.token)params.set('nextToken',window.token);
  const at=new Date(now).toISOString();
  await db.query('UPDATE amazon_finance_sync SET last_attempt=$2 WHERE account_id=$1',[account.id,at]);
  try{
   if(!['Amazon.eg','ARBP9OOSHTCHU','EG'].includes(account.marketplace))throw Error('سوق الحساب غير مدعوم في دورة EGP الحالية');
   const response=await request('/finances/2024-06-19/transactions?'+params);
   const body=await response.json().catch(()=>({}));
   if(!response.ok){const error=Error(response.status===403?'Finances API: التطبيق يحتاج صلاحية Finance and Accounting في Seller Central':'Finances API: HTTP '+response.status+' '+(body.errors?.[0]?.code||''));error.httpStatus=response.status;error.retryAfter=Number(response.headers.get('retry-after'));throw error;}
   const list=body.payload?.transactions;
   if(!Array.isArray(list))throw Error('شكل صفحة Finances API غير متوقع');
   const next=body.payload?.nextToken||null;
   if(next&&(typeof next!=='string'||next===window.token||window.seen.includes(next)))throw Error('تكررت صفحة Finances API؛ لم يتم تحريك نقطة الاستكمال');
   const records=[],invalid=[];
   for(const tx of list){try{const rec=normalizeTransaction(tx,MARKETPLACE);if(rec)records.push({tx,rec});}catch(e){invalid.push((tx?.transactionId||'?')+': '+e.message);}}
   // A failed write must not abort the transaction before the failure is recorded.
   await db.query('SAVEPOINT finance_page');
   let changed;try{changed=await save(account,records);}catch(e){await db.query('ROLLBACK TO SAVEPOINT finance_page');throw e;}
   const previous=store.parse(state.stats)||{};
   const stats={changed:(window.token?previous.changed||0:0)+changed,received:(window.token?previous.received||0:0)+records.length,invalid:(window.token?previous.invalid||0:0)+invalid.length,window:{from:window.start,to:window.end,full:window.full}};
   if(next){
    await db.query(`UPDATE amazon_finance_sync SET window_start=$2,window_end=$3,window_full=$4,next_token=$5,seen_tokens=$6::jsonb,next_run_at=$7,status='catching_up',error=$8,stats=$9::jsonb WHERE account_id=$1`,[account.id,window.start,window.end,window.full,next,JSON.stringify([...window.seen,next]),new Date(now+PAGE_GAP).toISOString(),invalid[0]||null,JSON.stringify(stats)]);
   }else{
    await db.query(`UPDATE amazon_finance_sync SET cursor_at=$2,last_full_at=CASE WHEN $3::boolean THEN $4::timestamptz ELSE last_full_at END,window_start=NULL,window_end=NULL,window_full=false,next_token=NULL,seen_tokens='[]',next_run_at=$5,last_success=$4,status=$6,error=$7,stats=$8::jsonb WHERE account_id=$1`,[account.id,window.end,window.full,at,new Date(now+INTERVAL).toISOString(),stats.invalid?'review':'current',invalid[0]?'معاملات لم تُقرأ: '+invalid[0]:null,JSON.stringify(stats)]);
    await freshness.record(account.name,'finances',!stats.invalid);
   }
   return {...stats,complete:!next};
  }catch(error){
   const delay=Math.max(INTERVAL,Number(error.retryAfter||0)*1000);
   await db.query(`UPDATE amazon_finance_sync SET status='failed',error=$2,next_run_at=$3,next_token=CASE WHEN $4::boolean THEN NULL ELSE next_token END WHERE account_id=$1`,[account.id,String(error.message).slice(0,500),new Date(now+delay).toISOString(),error.httpStatus===400]);
   await freshness.record(account.name,'finances',false);
   if(state.error!==error.message)await store.notify(account.name,'sync-error','تعذّر تحديث المعاملات المالية المباشرة',{message:error.message},account.workspace_id);
   return {error:error.message};
  }
 });
}
// One-time history: walk backwards from the start of the live coverage to HISTORY_DAYS ago, one page per call.
const HISTORY_DAYS=180,HISTORY_WINDOW=30*86400000;
async function historyStep(account,request,now=Date.now()){
 return db.transaction(async()=>{
  if(!(await db.query('SELECT pg_try_advisory_xact_lock(hashtext($1)) AS locked',['finances-api:'+account.id])).rows[0].locked)return {skipped:true};
  const state=(await db.query('SELECT * FROM amazon_finance_sync WHERE account_id=$1 FOR UPDATE',[account.id])).rows[0];
  // History starts only after the live sync has completed its first full window.
  if(!state||!state.last_full_at||state.history_status==='done'||Date.parse(state.history_next_at)>now)return {skipped:true};
  const target=state.history_target?Date.parse(state.history_target):now-HISTORY_DAYS*86400000;
  let start,end,token=null,seen=[];
  if(state.history_token&&state.history_window_start){start=Date.parse(state.history_window_start);end=Date.parse(state.history_window_end);token=state.history_token;seen=store.parse(state.history_seen)||[];}
  else{end=state.history_until?Date.parse(state.history_until):Date.parse(state.last_full_at)-FULL_DAYS*86400000;start=Math.max(target,end-HISTORY_WINDOW);}
  if(end<=target){await db.query(`UPDATE amazon_finance_sync SET history_status='done',history_target=$2 WHERE account_id=$1`,[account.id,new Date(target).toISOString()]);return {done:true};}
  const params=new URLSearchParams({postedAfter:new Date(start).toISOString(),postedBefore:new Date(end).toISOString(),marketplaceId:MARKETPLACE});if(token)params.set('nextToken',token);
  try{
   const response=await request('/finances/2024-06-19/transactions?'+params);
   const body=await response.json().catch(()=>({}));
   if(!response.ok){const error=Error('Finances API (السجل التاريخي): HTTP '+response.status+' '+(body.errors?.[0]?.code||''));error.retryAfter=Number(response.headers.get('retry-after'));throw error;}
   const list=body.payload?.transactions;if(!Array.isArray(list))throw Error('شكل صفحة Finances API غير متوقع');
   const next=body.payload?.nextToken||null;
   if(next&&(typeof next!=='string'||next===token||seen.includes(next)))throw Error('تكررت صفحة Finances API في السجل التاريخي');
   const records=[],invalid=[];
   for(const tx of list){try{const rec=normalizeTransaction(tx,MARKETPLACE);if(rec)records.push({tx,rec});}catch(e){invalid.push((tx?.transactionId||'?')+': '+e.message);}}
   await db.query('SAVEPOINT finance_history');
   let changed;try{changed=await save(account,records);}catch(e){await db.query('ROLLBACK TO SAVEPOINT finance_history');throw e;}
   const previous=store.parse(state.history_stats)||{};
   const stats={received:(previous.received||0)+records.length,changed:(previous.changed||0)+changed,invalid:(previous.invalid||0)+invalid.length,pages:(previous.pages||0)+1,through:new Date(next?end:start).toISOString()};
   const finished=!next&&start<=target;
   await db.query(`UPDATE amazon_finance_sync SET history_target=$2,history_until=CASE WHEN $3::text IS NULL THEN $4::timestamptz ELSE history_until END,history_window_start=CASE WHEN $3::text IS NULL THEN NULL ELSE $4::timestamptz END,history_window_end=CASE WHEN $3::text IS NULL THEN NULL ELSE $5::timestamptz END,history_token=$3,history_seen=$6::jsonb,history_next_at=$7,history_status=$8,history_error=$9,history_stats=$10::jsonb WHERE account_id=$1`,
    [account.id,new Date(target).toISOString(),next,new Date(start).toISOString(),new Date(end).toISOString(),JSON.stringify(next?[...seen,next]:[]),new Date(now+PAGE_GAP).toISOString(),finished?'done':'running',invalid[0]||null,JSON.stringify(stats)]);
   return {...stats,done:finished};
  }catch(error){
   await db.query(`UPDATE amazon_finance_sync SET history_status='failed',history_error=$2,history_next_at=$3 WHERE account_id=$1`,[account.id,String(error.message).slice(0,500),new Date(now+Math.max(INTERVAL,Number(error.retryAfter||0)*1000)).toISOString()]);
   return {error:error.message};
  }
 });
}
async function run(){
 const amazon=require('./amazon'),credentials=(await amazon.readAccounts()).filter(a=>a.ready);
 const accounts=(await db.query('SELECT id,name,marketplace,workspace_id FROM amazon_accounts ORDER BY id')).rows,results=[];
 for(const account of accounts){
  const credential=credentials.find(c=>c.name===account.name);if(!credential)continue;
  const request=url=>amazon.ordersRequest(credential,url);
  results.push({account:account.name,...await step(account,request),history:await historyStep(account,request)});
 }
 return results;
}
async function forOrder(accountId,orderId){
 // Re-normalized from the stored payload so mapping fixes apply to transactions already saved.
 return (await db.query('SELECT payload FROM amazon_finance_transactions WHERE account_id=$1 AND order_id=$2 ORDER BY posted_at,transaction_id',[accountId,orderId])).rows.map(row=>normalizeTransaction(store.parse(row.payload))).filter(Boolean);
}
module.exports={step,historyStep,run,windowFor,forOrder};
