const db=require('../database/client');
const store=require('../repositories/data.repository');
const history=require('../repositories/order-history.repository');
const {matchOrder}=require('@axel/domain/src/orders-api');
const {classifyOrder,isSalesOrder}=require('@axel/domain/src/order-sales');
const eligible=row=>isSalesOrder(classifyOrder(row));
const parse=store.parse;
const comparable=row=>JSON.stringify(['sku','asin','quantity','item-price','order-status','item-status','sales-channel'].map(k=>String(row[k]??'')).concat(row._ordersApi?.retailUnitPrice?.amount??null));
async function applyOrder(account,lines){
 const id=lines[0]['amazon-order-id'];
 const existing=(await db.query("SELECT id,ukey,data FROM rows WHERE kind='orders' AND account_id=$1 AND data->>'amazon-order-id'=$2 FOR UPDATE",[account.id,id])).rows.map(r=>({...r,data:parse(r.data)}));
 if(!existing.length&&lines[0]['merchant-order-id']){
  const alias=lines[0]['merchant-order-id'];
  const conflict=await db.query("SELECT 1 FROM rows WHERE kind='orders' AND account_id=$1 AND (data->>'amazon-order-id'=$2 OR data->>'merchant-order-id'=$2) LIMIT 1",[account.id,alias]);
  if(conflict.rowCount)return {review:'معرّف API مختلف عن طلب موجود بنفس المرجع؛ يلزم مطابقة المعرّفات',added:0,updated:0,unchanged:0};
 }
 let plan;
 try{plan=matchOrder(lines,existing);}catch(e){return {review:e.message,added:0,updated:0,unchanged:0};}
 if(plan.some(({row,existing:old})=>old&&Date.parse(row['last-updated-date'])>=Date.parse(old.data['last-updated-date'])&&row['item-price']===null&&old.data['item-price']!=null&&String(old.data['item-price']).trim()!==''&&Number.isFinite(Number(old.data['item-price']))&&eligible(row)))return {review:'استجابة API لا تحتوي مبلغًا لبند بيع له مبلغ محفوظ؛ تم الاحتفاظ بالسجل حتى اكتمال الاستجابة',added:0,updated:0,unchanged:0};
 const result={added:0,updated:0,unchanged:0,changedKeys:[]},used=new Set(existing.map(r=>r.ukey)),events=[];
 const event=(lineKey,before,after)=>events.push(history.event({workspaceId:account.workspace_id,accountId:account.id,lineKey,before,after,source:'Orders API'}));
 for(const {row,existing:old} of plan){
  if(old&&Date.parse(old.data['last-updated-date'])>Date.parse(row['last-updated-date'])){result.unchanged++;continue;}
  const merged={...old?.data,...row};
  // Buyer addresses from previous reports are retained, never requested by this integration.
  if(old){
   if(JSON.stringify(old.data)===JSON.stringify(merged)){result.unchanged++;continue;}
   await db.query('UPDATE rows SET data=$2::jsonb WHERE id=$1',[old.id,JSON.stringify(merged)]);result.updated++;event(old.ukey,old.data,merged);
   if(comparable(old.data)!==comparable(merged))result.changedKeys.push(old.ukey);
  }else{
   const prefix=account.name+'::'+id+'|'+row.sku+'#';let n=1;while(used.has(prefix+n))n++;const key=prefix+n;used.add(key);
   await db.query('INSERT INTO rows(kind,ukey,data,workspace_id,account_id) VALUES(\'orders\',$1,$2::jsonb,$3,$4)',[key,JSON.stringify(row),account.workspace_id,account.id]);result.added++;result.changedKeys.push(key);event(key,null,row);
  }
 }
 await history.record(events);
 return result;
}
async function applyPage(account,orders){
 await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['orders-import:'+account.id]);
 const stats={orders:orders.length,added:0,updated:0,unchanged:0,review:0},changed=[];
 for(const lines of orders){
  const id=lines[0]['amazon-order-id'];
  const previous=(await db.query('SELECT payload FROM amazon_order_snapshots WHERE account_id=$1 AND order_id=$2',[account.id,id])).rows[0];
  if(previous&&Date.parse(parse(previous.payload)[0]['last-updated-date'])>Date.parse(lines[0]['last-updated-date'])){stats.unchanged+=lines.length;continue;}
  const result=await applyOrder(account,lines);for(const k of ['added','updated','unchanged'])stats[k]+=result[k];if(result.review)stats.review++;
  const missingPrice=lines.some(row=>eligible(row)&&row['item-price']===null);
  await db.query(`INSERT INTO amazon_order_snapshots(account_id,order_id,payload,error,detail_after) VALUES($1,$2,$3::jsonb,$4,CASE WHEN $5::boolean THEN now()+interval '15 minutes' ELSE NULL END) ON CONFLICT(account_id,order_id) DO UPDATE SET payload=excluded.payload,error=excluded.error,updated_at=now(),detail_after=CASE WHEN $5::boolean THEN COALESCE(amazon_order_snapshots.detail_after,now()+interval '15 minutes') ELSE NULL END`,[account.id,id,JSON.stringify(lines),result.review||null,missingPrice]);
  if(result.changedKeys?.length)changed.push({id,keys:result.changedKeys});
 }
 if(changed.length)await store.notify(account.name,'orders',`طلبات Amazon: ${stats.added} بند جديد، ${changed.length} طلب تغيّر`,{added:stats.added,updated:stats.updated,rowKeys:changed.flatMap(r=>r.keys),orderIds:changed.map(r=>r.id),source:'Orders API'},account.workspace_id);
 return stats;
}
module.exports={applyPage,applyOrder};
