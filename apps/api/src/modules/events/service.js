const crypto=require('node:crypto');
const db=require('../../database/client');
const settings=require('../../repositories/settings.repository');
const{fail}=require('../../services/http');
const types={ORDER_CHANGE:'طلبات ومبيعات',FBA_INVENTORY_AVAILABILITY_CHANGES:'مخزون FBA',FBA_OUTBOUND_SHIPMENT_STATUS:'شحنات صادرة من FBA',TRANSACTION_UPDATE:'معاملات مالية'};
const parse=value=>typeof value==='string'?JSON.parse(value):value;
function normalize(event){
 if(!event||typeof event!=='object'||Array.isArray(event))throw fail(400,'صيغة حدث غير صالحة');
 const kind=event.NotificationType||event.notificationType,meta=event.NotificationMetadata||event.notificationMetadata||{};
 const id=meta.NotificationId||meta.notificationId,subscription=meta.SubscriptionId||meta.subscriptionId,at=event.EventTime||event.eventTime;
 if(!Object.hasOwn(types,kind)||typeof id!=='string'||!id||id.length>200||typeof subscription!=='string'||!subscription||subscription.length>200||typeof at!=='string'||!Number.isFinite(Date.parse(at)))throw fail(400,'أكمل نوع الحدث ومعرّفه واشتراكه وتوقيته');
 const payload=event.Payload||event.payload;if(!payload||typeof payload!=='object'||Array.isArray(payload))throw fail(400,'الحدث لا يحتوي على بيانات صالحة');
 return {id,subscription,kind,at:new Date(at).toISOString(),payload};
}
async function receive(req,body){
 const accountId=body?.accountId;if(typeof accountId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId))throw fail(401,'مصدر الحدث غير موثّق');
 if(Buffer.byteLength(JSON.stringify(body))>1024*1024)throw fail(413,'حجم الحدث أكبر من المسموح');
 const token=/^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization||'')?.[1];
 const connection=(await db.query('SELECT * FROM amazon_event_connections WHERE account_id=$1 AND enabled',[accountId])).rows[0];
 const secret=connection?await settings.get('amazon-events:'+accountId):null;
 if(!token||!secret?.token||!crypto.timingSafeEqual(crypto.createHash('sha256').update(token).digest(),crypto.createHash('sha256').update(secret.token).digest()))throw fail(401,'مصدر الحدث غير موثّق');
 const event=normalize(body.event),subscriptions=parse(connection.subscriptions);
 if(subscriptions[event.kind]!==event.subscription)throw fail(403,'اشتراك الحدث لا يخص هذا الحساب');
 const inserted=await db.query('INSERT INTO amazon_event_inbox(workspace_id,account_id,notification_id,kind,event_at,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(account_id,notification_id) DO NOTHING RETURNING id',[connection.workspace_id,accountId,event.id,event.kind,event.at,JSON.stringify(event.payload)]);
 return {accepted:true,duplicate:!inserted.rowCount};
}
async function schedule(){
 await db.query("INSERT INTO jobs(type,workspace_id,account_id) SELECT DISTINCT 'event-sync',e.workspace_id,e.account_id FROM amazon_event_inbox e JOIN amazon_event_connections c ON c.account_id=e.account_id AND c.enabled WHERE e.status='pending' AND e.available_at<=now() ON CONFLICT DO NOTHING");
}
async function processBatch(job,run){
 if(!(await db.query('SELECT 1 FROM amazon_event_connections WHERE account_id=$1 AND workspace_id=$2 AND enabled',[job.account_id,job.workspace_id])).rowCount)return;
 const ids=(await db.query("UPDATE amazon_event_inbox SET status='processing',attempts=attempts+1 WHERE id IN (SELECT id FROM amazon_event_inbox WHERE account_id=$1 AND workspace_id=$2 AND status='pending' AND available_at<=now() ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED) RETURNING id",[job.account_id,job.workspace_id])).rows.map(row=>row.id);
 if(!ids.length)return;
 try{await run();await db.query("UPDATE amazon_event_inbox SET status='processed',processed_at=now(),error=NULL WHERE id=ANY($1::bigint[])",[ids]);}
 catch(error){await db.query("UPDATE amazon_event_inbox SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,available_at=now()+least(3600,power(2,attempts)*30)*interval '1 second',error='تعذّر تحديث الحساب؛ راجع سجل المزامنة' WHERE id=ANY($1::bigint[])",[ids]);throw error;}
}
async function recover(){await db.query("UPDATE amazon_event_inbox SET status=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END WHERE status='processing'");}
module.exports={types,normalize,receive,schedule,processBatch,recover};
