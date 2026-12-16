const {isSale,needsReview}=require('@axel/domain/src/order-sales');
const crypto=require('node:crypto');
const sql=require('../database/client');
const config=require('../config');
const logic=require('@axel/domain');
const prepared=require('../database/prepared');
const orderHistory=require('./order-history.repository');
const {financeEntry,unsettledKept,current}=require('@axel/domain/src/finances-api');
// Amazon: "financial events might not include orders from the last 48 hours".
const FINANCE_LAG_MS=48*3600000;
const KINDS=['product','shipment','manual','orders','returns','transactions','reimbursements','removals','fbastock','listing','ledger'];
const STORE_KEY={product:'products',shipment:'shipments',manual:'manual'};
let cache=null;
const invalidate=()=>{cache=null;latest.clear();};
const parse=value=>typeof value==='string'?JSON.parse(value):value;
async function accountIdentity(name){
 const row=(await sql.query('SELECT id,workspace_id FROM amazon_accounts WHERE name=$1',[name])).rows[0];
 return {account_id:row?.id || null,workspace_id:row?.workspace_id || config.defaultWorkspaceId};
}
async function notify(account,kind,title,detail={},workspaceId=null){
 const identity=await accountIdentity(account);
 if(workspaceId&&!account)identity.workspace_id=workspaceId;
 if(kind==='sync-error'&&(await sql.query("SELECT 1 FROM notifications WHERE account=$1 AND kind=$2 AND title=$3 AND at>now()-interval '1 hour' LIMIT 1",[account||'',kind,title])).rowCount)return;
 return (await sql.query('INSERT INTO notifications(at,account,kind,title,detail,workspace_id,account_id) VALUES(now(),$1,$2,$3,$4,$5,$6) RETURNING id',[account||'',kind,title,JSON.stringify(detail),identity.workspace_id,identity.account_id])).rows[0];
}
async function getNotes(kind){return new Map((await sql.query('SELECT ukey,value FROM notes WHERE kind=$1',[kind])).rows.map(r=>[r.ukey,r.value]));}
async function setNote(kind,ukey,value){await sql.query('INSERT INTO notes(kind,ukey,value) VALUES($1,$2,$3) ON CONFLICT(kind,ukey) DO UPDATE SET value=excluded.value',[kind,ukey,String(value??'')]);}
// ---- Incremental memory of the rows table. One full read per process (and every few hours as a safety net);
// after that only rows listed in rows_changes are re-read. The change window overlaps by 30 minutes so a
// transaction that commits late is never missed. Inside a transaction the shared memory is copied, never
// modified, because the transaction can still roll back.
const OVERLAP_MS=30*60000,FULL_RELOAD_MS=6*3600000;
let memo=null,memoLock=Promise.resolve();
const toEntry=r=>({kind:r.kind,ukey:r.ukey,account_id:r.account_id,data:parse(r.data)});
const dbNow=async()=>Date.parse((await sql.query('SELECT clock_timestamp() AS at')).rows[0].at);
async function fullRows(){
 const since=await dbNow(),rows=new Map();
 for(const r of (await sql.query('SELECT id,kind,ukey,account_id,data FROM rows ORDER BY id')).rows)rows.set(Number(r.id),toEntry(r));
 return {rows,since,loadedAt:Date.now()};
}
async function applyChanges(base,copy){
 const now=await dbNow();
 const ids=[...new Set((await sql.query('SELECT row_id FROM rows_changes WHERE changed_at>$1',[new Date(base.since-OVERLAP_MS).toISOString()])).rows.map(r=>Number(r.row_id)))];
 const rows=copy&&ids.length?new Map(base.rows):base.rows;
 if(ids.length){
  const fresh=new Map((await sql.query('SELECT id,kind,ukey,account_id,data FROM rows WHERE id=ANY($1::bigint[])',[ids])).rows.map(r=>[Number(r.id),toEntry(r)]));
  // A listed id that no longer exists was deleted.
  for(const id of ids){if(fresh.has(id))rows.set(id,fresh.get(id));else rows.delete(id);}
 }
 return {rows,since:now};
}
async function currentRows(){
 if(sql.inTransaction()){const base=memo&&Date.now()-memo.loadedAt<FULL_RELOAD_MS?memo:null;return base?(await applyChanges(base,true)).rows:(await fullRows()).rows;}
 const run=memoLock.then(async()=>{
  if(!memo||Date.now()-memo.loadedAt>=FULL_RELOAD_MS){memo=await fullRows();return memo.rows;}
  const next=await applyChanges(memo,false);memo.since=next.since;return memo.rows;
 });
 memoLock=run.catch(()=>{memo=null;});
 return run;
}
async function loadStore(){
 const store=Object.fromEntries(KINDS.map(k=>[STORE_KEY[k]||k,[]]));
 store.costPolicies=(await sql.query('SELECT p.asin,p.mode,p.country,p.manual_cost::float8 AS "manualCost",a.name account FROM product_cost_policies p JOIN amazon_accounts a ON a.id=p.account_id AND a.workspace_id=p.workspace_id')).rows;
 store.orderCosts=new Map([...await getNotes('order-cost')].map(([key,value])=>[key,+value]));
 const rows=await currentRows(),imported=new Map();
 // Workspace of each account: cost-sheet rows are shared between the sellers of one workspace only.
 const workspaceOf=new Map((await sql.query('SELECT id,workspace_id FROM amazon_accounts')).rows.map(a=>[a.id,a.workspace_id]));
 for(const[id,row]of rows){
  const list=store[STORE_KEY[row.kind]||row.kind];if(!list)continue;
  // Fresh objects every load: calculations may annotate them.
  list.push(row.kind==='product'?{...row.data,id,ukey:row.ukey,_workspace:workspaceOf.get(row.account_id)||null}:{...row.data,id,ukey:row.ukey});
  if(row.kind==='transactions'&&row.data.source==='settlement'){if(!imported.has(row.account_id))imported.set(row.account_id,new Set());imported.get(row.account_id).add(row.data['settlement id']);}
 }
 const finance=await financeTransactionRows(imported);
 // Settlement lines in Amazon's report terms: storage is "FBA Transaction fees", and a service charge's VAT sits under
 // "other" (taken from the Finances API record of the same charge). Totals do not change.
 for(const t of store.transactions){
  if(t.source!=='settlement')continue;
  if(t.type==='FBA Inventory Fee')t.type='FBA Transaction fees';
  if(t.type==='Seller Rewards')t.type='Others';
  if(t.type==='SAFE-T Reimbursement')t.type='SAFE-T reimbursement';
  if(t.type==='Service Fee'&&!(Number(t.other)||0)){const tax=finance.serviceTax.get(serviceTaxKey(t.account,t['date/time'],t.total));if(tax){t.other=String(tax);t['other transaction fees']=String(Math.round(((Number(t['other transaction fees'])||0)-tax)*100)/100);}}
 }
 // Per account: how the Finances API lines of imported settlements agree with those settlements.
 const {reconcile}=require('@axel/domain/src/finance-reconcile'),settled=store.transactions.filter(t=>t.source==='settlement');
 store.financeReconcile=[...new Set(finance.settledApi.map(r=>r.account))].map(account=>{const mine=x=>x.account===account;return {account,...reconcile(finance.settledApi.filter(mine),settled.filter(mine))};});
 store.transactions.push(...finance.rows);store.fbaDetail=finance.fbaDetail;
 store.financeCoverage=await financeCoverageByAccount();
 return store;
}
// Per account: the period Finances API has fully read (history start → checkpoint minus Amazon's 48-hour delay).
async function financeCoverageByAccount(){
 const rows=(await sql.query(`SELECT a.name,s.cursor_at,LEAST(s.last_full_at-interval '30 days',CASE WHEN s.history_until IS NOT NULL THEN s.history_until WHEN s.history_window_end IS NOT NULL THEN s.history_window_end ELSE (SELECT min(posted_at) FROM amazon_finance_transactions t WHERE t.account_id=a.id) END) AS start FROM amazon_finance_sync s JOIN amazon_accounts a ON a.id=s.account_id WHERE s.cursor_at IS NOT NULL`)).rows;
 return Object.fromEntries(rows.filter(r=>Number.isFinite(Date.parse(r.start))&&Number.isFinite(Date.parse(r.cursor_at))).map(r=>[r.name,{from:new Date(r.start).toISOString(),through:new Date(Date.parse(r.cursor_at)-FINANCE_LAG_MS).toISOString()}]));
}
// Finances API money whose settlement report is not imported yet, as transaction rows. When that settlement
// arrives its id is imported and these rows drop out, so the same money is never counted twice.
// What each stored payload contributes (normalized record + its rows), by account|transaction id, re-read only when
// updated_at changes. The raw payloads are not kept: with the full history there are tens of thousands of them.
// Filled inside transactions too: an entry is keyed by the payload's updated_at, so one read by a transaction that
// rolls back simply never matches again; without this, every cost freeze in the workers re-parsed every payload.
// Read incrementally, like the rows memory: one full read per process (and every few hours as a safety net), then only
// the lines whose updated_at moved, through an index; the window overlaps by 30 minutes so a late commit is never
// missed. Finance lines are never deleted. Without this, every data refresh in every process read the whole table
// with its payloads, and the database spent its time on that.
const financeMemo=new Map();
const financeState={since:null,loadedAt:0,sorted:null,lock:Promise.resolve()};
async function financeEntries(){
 const run=financeState.lock.then(async()=>{
  const full=!financeState.since||Date.now()-financeState.loadedAt>=FULL_RELOAD_MS;
  const now=await dbNow(),from=full?null:new Date(financeState.since-OVERLAP_MS).toISOString();
  const changed=(await sql.query('SELECT f.account_id,f.transaction_id,f.updated_at,f.posted_at,a.name,f.payload FROM amazon_finance_transactions f JOIN amazon_accounts a ON a.id=f.account_id'+(from?' WHERE f.updated_at>$1':''),from?[from]:[])).rows;
  if(full)financeMemo.clear();
  let moved=full;
  for(const r of changed){
   const k=r.account_id+'|'+r.transaction_id,version=String(r.updated_at);
   if(financeMemo.get(k)?.updated_at===version)continue;
   const payload=parse(r.payload);if(!payload)continue;
   financeMemo.set(k,{account_id:r.account_id,transaction_id:r.transaction_id,name:r.name,posted_at:String(r.posted_at),updated_at:version,entry:{updated_at:version,...financeEntry(payload)}});moved=true;
  }
  financeState.since=now;if(full)financeState.loadedAt=Date.now();
  if(moved||!financeState.sorted)financeState.sorted=[...financeMemo.values()].sort((a,b)=>a.posted_at.localeCompare(b.posted_at)||a.transaction_id.localeCompare(b.transaction_id));
  return financeState.sorted;
 });
 financeState.lock=run.catch(()=>{financeState.since=null;});
 return run;
}
async function financeTransactionRows(imported){
 const byAccount=new Map();
 for(const r of await financeEntries()){if(!byAccount.has(r.account_id))byAccount.set(r.account_id,{name:r.name,entries:[]});byAccount.get(r.account_id).entries.push(r.entry);}
 const rows=[],fbaDetail=new Map(),serviceTax=new Map(),settledApi=[],n=v=>Number(v)||0;
 for(const[accountId,{name,entries}]of byAccount){
  // When Amazon first recorded each line: a released record points to the deferred one it replaces, and Amazon's
  // payments report dates the line at that first recording.
  const postedById=new Map(entries.filter(e=>e.rec).map(e=>[e.rec.transactionId,e.rec.postedAt]));
  const firstPosted=rec=>[rec.postedAt,...(rec.releaseOf||[]).map(id=>postedById.get(id))].filter(Boolean).sort()[0]||rec.postedAt;
  let i=0;for(const e of unsettledKept(entries,imported.get(accountId)||new Set())){const at=firstPosted(e.rec);for(const row of e.rows){rows.push({...row,account:name,_amazonAt:at,id:'fin:'+row._financeId+':'+i,ukey:'fin:'+row._financeId+':'+i});i++;}}
  // Released Finances API lines whose settlement is imported: dropped from the calculations (the settlement is final),
  // kept here only to check them against that settlement (see finance-reconcile).
  const importedHere=imported.get(accountId)||new Set(),latest=new Set(current(entries.filter(e=>e.rec).map(e=>e.rec)).map(r=>r.transactionId));
  for(const e of entries)if(e.rec&&latest.has(e.rec.transactionId)&&e.rec.status!=='DEFERRED'&&e.rec.settlementId&&importedHere.has(e.rec.settlementId))for(const row of e.rows)settledApi.push({...row,account:name});
  // Pick & Pack / shipping / COD parts of every current order line, settled or not (see logic fbaSplit), and the date
  // Amazon first recorded the line (its payments report dates a line there, even when the money is released later).
  const valid=entries.filter(e=>e.rec),keep=new Set(current(valid.map(e=>e.rec)).map(r=>r.transactionId)),key=row=>name+'|'+row.type.toLowerCase()+'|'+row['order id']+'|'+(row.sku||'');
  for(const e of valid){if(!keep.has(e.rec.transactionId))continue;for(const row of e.rows){if(!/^(order|refund)$/i.test(row.type)||!row['order id'])continue;
   const k=key(row),x=fbaDetail.get(k)||{fba:0,pick:0,ship:0,cod:0,posted:null};
   x.fba+=n(row['fba fees']);x.pick+=n(row['fba pick pack']);x.ship+=n(row['fba shipping']);x.cod+=n(row['fba cod']);fbaDetail.set(k,x);}}
  for(const e of valid)for(const row of e.rows){if(!/^(order|refund)$/i.test(row.type)||!row['order id']||!e.rec.postedAt)continue;const x=fbaDetail.get(key(row));if(x&&(!x.posted||e.rec.postedAt<x.posted))x.posted=e.rec.postedAt;}
  // VAT of each service charge (ads, subscription), by account + posting second + total: a settlement line of the same
  // charge has only the total, and Amazon's report shows the VAT apart (see serviceTaxKey in loadStore).
  for(const e of valid)for(const row of e.rows)if(row.type==='Service Fee'&&n(row.other))serviceTax.set(serviceTaxKey(name,row['date/time'],row.total),n(row.other));
 }
 return {rows,fbaDetail,serviceTax,settledApi};
}
const serviceTaxKey=(account,at,total)=>{const ms=Date.parse(String(at||''));return account+'|'+(Number.isFinite(ms)?new Date(ms).toISOString().slice(0,19):'')+'|'+(Math.round((Number(total)||0)*100)/100);};
// Only record lists are filtered by account; orderCosts (Map) and financeCoverage (by name) pass through.
// workspaceProducts: the cost-sheet rows of every seller in the selected sellers' workspace(s), for the cost of an
// ASIN listed under another seller of the same workspace (see cost-reference "shared").
function selectAccounts(loaded,accounts){
 if(!accounts)return loaded;
 const selected=new Set(accounts),source=Object.fromEntries(Object.entries(loaded).map(([kind,rows])=>[kind,Array.isArray(rows)?rows.filter(row=>selected.has(row.account)):rows]));
 const workspaces=new Set(source.products.map(p=>p._workspace).filter(Boolean));
 source.workspaceProducts={list:loaded.products.filter(p=>p._workspace&&workspaces.has(p._workspace))};
 return source;
}
async function derived(accounts=null){
 if(sql.inTransaction())return logic.build(selectAccounts(await loadStore(),accounts));

 const version=(await sql.query('SELECT version FROM data_revision WHERE id=1')).rows[0].version;
 const today=new Date().toISOString().slice(0,10);
 // Publish the pending read before awaiting it: parallel page requests share one load.
 const key=accounts?JSON.stringify([...accounts].sort()):'*';
 // A page read while background sync data is being recalculated gets the answer from moments ago instead of
 // starting or waiting for the calculation; the background warmer builds the new one. Only for page reads
 // (see readStale), only the same day, and never a calculation older than STALE_MS.
 const last=latest.get(key);
 if(staleReads.getStore()&&last&&last.at>sql.writes.at+1000&&Date.now()-sql.writes.at>15000&&last.today===today&&Date.now()-last.at<STALE_MS&&!(cache?.version===version&&cache.today===today&&cache.done.has(key)))return last.data;
 if(!cache||version!==cache.version||today!==cache.today)cache={version,today,source:loadStore(),views:new Map(),done:new Set()};
 const entry=cache;
 if(!entry.views.has(key))entry.views.set(key,(async()=>{
  const built=logic.build(selectAccounts(await entry.source,accounts),today);entry.done.add(key);
  // A slower build of an older revision never replaces a newer one.
  if(!(Number(latest.get(key)?.version)>Number(entry.version)))latest.set(key,{data:built,today,version:entry.version,at:Date.now()});
  return built;
 })().catch(error=>{entry.views.delete(key);if(cache===entry)cache=null;throw error;}));
 return entry.views.get(key);
}
const {AsyncLocalStorage}=require('node:async_hooks');
// latest: the newest finished calculation per account set.
const staleReads=new AsyncLocalStorage(),STALE_MS=2*60*1000,latest=new Map();
// Runs fn so that its derived() reads may use the previous calculation while a newer one is still being built.
const readStale=fn=>staleReads.run(true,fn);
async function bulkRows(rows){
 if(!rows.length)return;
  rows=[...new Map(rows.map(row=>[[row.workspace_id,row.kind,row.ukey].join('|'),row])).values()];
 await sql.query(`INSERT INTO rows(kind,ukey,data,workspace_id,account_id)
 SELECT r.kind,r.ukey,r.data,r.workspace_id::uuid,r.account_id::uuid FROM jsonb_to_recordset($1::jsonb) AS r(kind text,ukey text,data jsonb,workspace_id text,account_id text)
 ON CONFLICT(workspace_id,kind,ukey) DO UPDATE SET data=excluded.data,account_id=excluded.account_id WHERE rows.data IS DISTINCT FROM excluded.data`,[JSON.stringify(rows)]);
}
async function ingest(kind,rows,keyFn,keepOld){
 const result={added:0,updated:0,unchanged:0,fields:{}};
 const seen=new Map(),identities=new Map(),incoming=[],noticeChanges=[];
 for(const row of rows){
  const name=row.account || '';
  if(!identities.has(name))identities.set(name,await accountIdentity(name));
  let key=(name?name+'::':'')+keyFn(row);
  if(['orders','transactions','ledger'].includes(kind)){const n=(seen.get(key)||0)+1;seen.set(key,n);key+='#'+n;}
  incoming.push({kind,ukey:key,data:row,...identities.get(name)});
 }
 await sql.transaction(async()=>{
  if(kind==='orders')for(const id of [...new Set([...identities.values()].map(i=>i.account_id))].sort())await sql.query('SELECT pg_advisory_xact_lock(hashtext($1))',['orders-import:'+id]);
  for(let offset=0;offset<incoming.length;offset+=1000){
   const batch=incoming.slice(offset,offset+1000);
   const before=new Map((await sql.query('SELECT ukey,data FROM rows WHERE kind=$1 AND ukey=ANY($2::text[]) FOR UPDATE',[kind,batch.map(r=>r.ukey)])).rows.map(row=>[row.ukey,parse(row.data)]));
   const protectedOrders=kind==='orders'?new Set((await sql.query("SELECT DISTINCT account_id,data->>'amazon-order-id' AS order_id FROM rows WHERE kind='orders' AND data ? '_ordersApi' AND account_id=ANY($1::uuid[]) AND data->>'amazon-order-id'=ANY($2::text[])",[[...new Set(batch.map(r=>r.account_id))],[...new Set(batch.map(r=>r.data['amazon-order-id']))]])).rows.map(r=>r.account_id+'|'+r.order_id)):new Set();
   const changes=[],events=[];
   const track=(item,old)=>{if(kind==='orders')events.push(orderHistory.event({workspaceId:item.workspace_id,accountId:item.account_id,lineKey:item.ukey,before:old||null,after:item.data,source:'تقرير الطلبات'}));};
   for(const item of batch){
    if(kind==='orders'&&protectedOrders.has(item.account_id+'|'+item.data['amazon-order-id'])){result.unchanged++;continue;}
    const old=before.get(item.ukey);
    if(!old){result.added++;item.isNew=true;changes.push(item);track(item,null);}
    else if(JSON.stringify(old)!==JSON.stringify(item.data)&&!(keepOld&&keepOld(old,item.data))){
     const fields=new Set([...Object.keys(old),...Object.keys(item.data)]);let changed=false;
     for(const field of fields)if(String(old[field]??'')!==String(item.data[field]??'')){result.fields[field]=(result.fields[field]||0)+1;changed=true;}
     if(changed){result.updated++;changes.push(item);track(item,old);}else result.unchanged++;
    }else result.unchanged++;
    if(!old||changes.at(-1)===item)before.set(item.ukey,item.data);
   }
   await bulkRows(changes);await orderHistory.record(events);noticeChanges.push(...changes);
  }
  for(const account of new Set(noticeChanges.map(item=>item.data.account||''))){
   const changed=noticeChanges.filter(item=>(item.data.account||'')===account),added=changed.filter(item=>item.isNew).length;
   const detail={added,updated:changed.length-added,fields:result.fields};
   if(['orders','returns','reimbursements'].includes(kind))detail.rowKeys=changed.map(item=>item.ukey);
   if(kind==='orders')detail.orderIds=[...new Set(changed.map(item=>item.data['amazon-order-id']).filter(Boolean))];
   await notify(account,kind,`${kind}: ${added} جديد، ${changed.length-added} تحديث`,detail);
  }
 });
 if(result.added||result.updated)invalidate();return result;
}
async function insertRow(kind,data,workspaceId){
 const identity=await accountIdentity(data.account);
 const row=(await sql.query('INSERT INTO rows(kind,ukey,data,workspace_id,account_id) VALUES($1,$2,$3,$4,$5) RETURNING id',[kind,crypto.randomUUID(),JSON.stringify(data),workspaceId||identity.workspace_id,identity.account_id])).rows[0];invalidate();return row.id;
}
async function patchRow(kind,id,patch){const result=await sql.query('UPDATE rows SET data=data||$3::jsonb WHERE kind=$1 AND id=$2',[kind,id,JSON.stringify(patch)]);invalidate();return result.rowCount>0;}
async function replaceKind(kind,rows,workspaceId=config.defaultWorkspaceId){
 const identities=new Map();for(const row of rows)if(!identities.has(row.account))identities.set(row.account,await accountIdentity(row.account));
 for(const row of rows)if(identities.get(row.account).workspace_id!==workspaceId)throw Error('A product account does not belong to this workspace');
 await sql.transaction(async()=>{await sql.query('DELETE FROM rows WHERE kind=$1 AND workspace_id=$2',[kind,workspaceId]);for(let i=0;i<rows.length;i+=1000)await bulkRows(rows.slice(i,i+1000).map(row=>({kind,ukey:crypto.randomUUID(),data:row,...identities.get(row.account)})));});invalidate();
}
// Replaces the rows of one kind that came from one source (for example a Google Sheet) in one workspace.
// Rows of the same kind from any other source (for example expenses typed into Axel by hand) are kept.
async function replaceSourceRows(kind,workspaceId,source,rows){
 const identities=new Map();for(const row of rows)if(!identities.has(row.account))identities.set(row.account,await accountIdentity(row.account));
 for(const row of rows){const id=identities.get(row.account);if(!id.account_id||id.workspace_id!==workspaceId)throw Error('حساب لا يتبع مساحة العمل: '+row.account);}
 await sql.transaction(async()=>{await sql.query("DELETE FROM rows WHERE kind=$1 AND workspace_id=$2 AND data->>'source'=$3",[kind,workspaceId,source]);for(let i=0;i<rows.length;i+=1000)await bulkRows(rows.slice(i,i+1000).map(data=>({kind,ukey:crypto.randomUUID(),data,...identities.get(data.account)})));});
 invalidate();
}
async function replaceKindFor(kind,account,rows){
 const normalize=value=>{const{at,id,ukey,...rest}=value;return JSON.stringify(Object.fromEntries(Object.entries(rest).sort(([a],[b])=>a.localeCompare(b))));};
 const identity=await accountIdentity(account);
 const before=(await sql.query('SELECT data FROM rows WHERE kind=$1 AND account_id=$2',[kind,identity.account_id])).rows.map(r=>normalize(parse(r.data))).sort();
 if(JSON.stringify(before)===JSON.stringify(rows.map(normalize).sort()))return {changed:false};
 await sql.transaction(async()=>{await sql.query('DELETE FROM rows WHERE kind=$1 AND account_id=$2',[kind,identity.account_id]);for(let i=0;i<rows.length;i+=1000)await bulkRows(rows.slice(i,i+1000).map(data=>({kind,ukey:crypto.randomUUID(),data,...identity})));await notify(account,kind,`${kind}: تم تحديث بيانات ${rows.length} منتج`,{count:rows.length});});invalidate();return {changed:true};
}
async function freezeOrderCosts({accounts=null,asin=null}={}){
 // Warm the shared row memory first, outside the transaction: inside one it is only copied, never filled, so a
 // worker whose every read happens here would otherwise re-read the whole rows table each time.
 if(!sql.inTransaction())await currentRows();
 return sql.transaction(async()=>{
 await sql.query("SELECT pg_advisory_xact_lock(hashtext('product-cost-reference'))");invalidate();
 const d=await derived(accounts);const records=[];
 for(const row of d.orders)if((!asin||row.asin===asin)&&!row.costFrozen&&row.productFound&&row.unitCost>0)records.push({ukey:row.ukey,value:String(row.unitCost)});
 for(const row of d.reimbursements)if((!asin||row.asin===asin)&&!row.costFrozen&&row.productFound&&row.cost>0)records.push({ukey:'reimb|'+row.ukey,value:String(row.cost)});
 if(records.length)await sql.query("INSERT INTO notes(kind,ukey,value) SELECT 'order-cost',r.ukey,r.value FROM jsonb_to_recordset($1::jsonb) AS r(ukey text,value text) ON CONFLICT DO NOTHING",[JSON.stringify(records)]);
 if(records.length)invalidate();return records.length;
 });
}
async function financialCoverage(account,from,to){
 const settled=(await sql.query(`SELECT DISTINCT data->>'settlement start' AS start,data->>'settlement end' AS "end" FROM rows WHERE kind='transactions' AND data->>'account'=$1 AND data->>'source'='settlement' ORDER BY start`,[account])).rows.filter(p=>p.start&&p.end);
 // Finances API covers from its first full window up to its checkpoint, minus Amazon's 48-hour delay for order events.
 const api=(await sql.query(`SELECT s.cursor_at,LEAST(s.last_full_at-interval '30 days',CASE WHEN s.history_until IS NOT NULL THEN s.history_until WHEN s.history_window_end IS NOT NULL THEN s.history_window_end ELSE (SELECT min(posted_at) FROM amazon_finance_transactions t WHERE t.account_id=a.id) END) AS start FROM amazon_finance_sync s JOIN amazon_accounts a ON a.id=s.account_id WHERE a.name=$1 AND s.cursor_at IS NOT NULL`,[account])).rows[0];
 const apiThrough=api&&Number.isFinite(Date.parse(api.cursor_at))?new Date(Date.parse(api.cursor_at)-FINANCE_LAG_MS).toISOString():null;
 const periods=[...settled,...(apiThrough&&Number.isFinite(Date.parse(api.start))&&Date.parse(apiThrough)>Date.parse(api.start)?[{start:new Date(api.start).toISOString(),end:apiThrough}]:[])].sort((a,b)=>Date.parse(a.start)-Date.parse(b.start));
 let cursor=Date.parse(from+'T00:00:00Z');const end=Date.parse(to+'T00:00:00Z')+86400000,gaps=[];
 for(const p of periods){const a=Date.parse(p.start),b=Date.parse(p.end);if(!Number.isFinite(a)||!Number.isFinite(b)||b<=cursor||a>=end)continue;if(a>cursor)gaps.push({from:new Date(cursor).toISOString(),to:new Date(Math.min(a,end)).toISOString()});cursor=Math.max(cursor,Math.min(b,end));}
 if(cursor<end)gaps.push({from:new Date(cursor).toISOString(),to:new Date(end).toISOString()});
 // The stretch after what Finances API has fully read is Amazon's still-open financial cycle (its events arrive
 // up to 48 hours late): payments on their way, not missing data. Only gaps before it are missing.
 const openFrom=apiThrough&&Date.parse(apiThrough)>Date.now()-FINANCE_LAG_MS-6*3600000?Date.parse(apiThrough):null;
 const last=gaps[gaps.length-1],pending=openFrom!==null&&last&&Date.parse(last.from)>=openFrom-60000&&Date.parse(last.to)>=end?gaps.pop():null;
 return {first:periods[0]?.start||null,last:settled.map(p=>p.end).sort().pop()||null,apiThrough,complete:gaps.length===0,gaps,pending};
}
// Re-pricing every order is heavy (a full calculation). It runs BEFORE any write transaction: inside one, the first
// written row locks data_revision until commit, and every sync worker waits that long. orderCostCandidates computes
// the costs (optionally with a product list that is about to replace the stored one); applyOrderCosts writes only the
// changes, in a short transaction.
async function orderCostCandidates(workspaceId,products=null){
 const names=new Set((await sql.query('SELECT name FROM amazon_accounts WHERE workspace_id=$1',[workspaceId])).rows.map(a=>a.name));
 const loaded=await loadStore();
 const source=Object.fromEntries(Object.entries(loaded).map(([key,rows])=>[key,key==='orderCosts'?new Map():Array.isArray(rows)?rows.filter(r=>names.has(r.account)):rows]));
 if(products)source.products=products.filter(p=>names.has(p.account)).map(p=>({...p,_workspace:workspaceId}));
 const current=logic.build(source),candidates=[];let unresolved=0;
 for(const [kind,rows,field,prefix]of [['orders',current.orders,'unitCost',''],['reimbursements',current.reimbursements,'cost','reimb|']])for(const row of rows){
  const value=row[field];
  if(!row.productFound||!Number.isFinite(value)||value<=0){unresolved++;continue;}
  const policy=loaded.costPolicies.find(p=>p.account===row.account&&p.asin===row.asin);
  candidates.push({ukey:prefix+row.ukey,account:row.account,kind,asin:row.asin||'',value,policy:policy||{mode:'auto'},basis:row.costMatchBasis||'Selected current ASIN cost'});
 }
 return {candidates,unresolved};
}
async function applyOrderCosts(workspaceId,{candidates,unresolved},source){
 return sql.transaction(async()=>{
  await sql.query("SELECT pg_advisory_xact_lock(hashtext('product-cost-reference'))");
  // Compared with the stored costs at write time, so a cost frozen meanwhile is counted correctly.
  const previous=new Map((await sql.query("SELECT ukey,value FROM notes WHERE kind='order-cost'")).rows.map(r=>[r.ukey,+r.value]));
  const records=[],stats={changedOrders:0,changedReimbursements:0,initialized:0,unchanged:0,kept:0,unresolved};
  for(const c of candidates){
   const before=previous.get(c.ukey);
    // A cost frozen on an order is final: a new sheet read never changes it, it only fills orders that have none yet.
    if(before!==undefined){if(Math.abs(before-c.value)<1e-9)stats.unchanged++;else stats.kept++;continue;}
    stats.initialized++;
   records.push({ukey:c.ukey,account:c.account,kind:c.kind,asin:c.asin,before:before===undefined?null:String(before),value:String(c.value),source:{...source,policy:c.policy,basis:c.basis}});
  }
  if(records.length){
   await sql.query('INSERT INTO cost_refresh_history(workspace_id,account,kind,ukey,asin,before_value,after_value,source) SELECT $1,r.account,r.kind,r.ukey,r.asin,r.before,r.value,r.source FROM jsonb_to_recordset($2::jsonb) AS r(account text,kind text,ukey text,asin text,before text,value text,source jsonb)',[workspaceId,JSON.stringify(records)]);
   await sql.query("INSERT INTO notes(kind,ukey,value) SELECT 'order-cost',r.ukey,r.value FROM jsonb_to_recordset($1::jsonb) AS r(ukey text,value text) ON CONFLICT(kind,ukey) DO UPDATE SET value=excluded.value",[JSON.stringify(records)]);
   invalidate();
  }
  return stats;
 });
}
async function refreshOrderCosts(workspaceId,source){return applyOrderCosts(workspaceId,await orderCostCandidates(workspaceId),source);}
async function refreshSummaries(){
 const d=await derived(),dates=d.orders.map(o=>o.date).filter(Boolean).sort(),from=dates[0]||new Date().toISOString().slice(0,10),to=new Date().toISOString().slice(0,10);
 const historyStatus=(await sql.query('SELECT status FROM sync_runs ORDER BY id DESC LIMIT 1')).rows[0]?.status||'not-started';
 const sources=await getNotes('product-source');
 for(const entry of (await sql.query('SELECT name,workspace_id FROM amazon_accounts')).rows){
  const account=entry.name,source=sources.get(entry.workspace_id)||(entry.workspace_id===config.defaultWorkspaceId?sources.get('snapshot'):null);
  const view=await derived([account]),metrics=logic.dashboard(view,from,to),fees=await financialCoverage(account,from,to),missingCosts=view.orders.filter(o=>isSale(o)&&!o.productFound).length;
  const data={from,to,missingCosts,historyStatus,fees,profitComplete:missingCosts===0&&historyStatus==='completed'&&fees.complete,costSource:source?JSON.parse(source):null,metrics:metrics.map(r=>({metric:r.metric,value:r.metric==='Net Profit'&&!fees.complete?null:r.total}))};
  await sql.query('INSERT INTO account_summaries VALUES($1,now(),$2) ON CONFLICT(account) DO UPDATE SET computed_at=excluded.computed_at,data=excluded.data',[account,JSON.stringify(data)]);
 }
}
async function dailyBackup(){
 const result=await sql.query("INSERT INTO jobs(type,workspace_id) VALUES('backup',$1) ON CONFLICT DO NOTHING RETURNING id",[config.defaultWorkspaceId]);return result.rows[0]?.id || null;
}
module.exports={db:prepared,dir:config.keysDir,derived,ingest,insertRow,patchRow,replaceKind,replaceKindFor,freezeOrderCosts,refreshOrderCosts,orderCostCandidates,applyOrderCosts,getNotes,setNote,notify,refreshSummaries,financialCoverage,dailyBackup,invalidate,parse,accountIdentity,readStale};
module.exports.replaceSourceRows=replaceSourceRows;

