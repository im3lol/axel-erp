const crypto=require('node:crypto');
const db=require('../../database/client');
const settings=require('../../repositories/settings.repository');
const scope=require('../workspaces/repository');
const{owner,fail}=require('../../services/http');
const events=require('./service');
const parse=value=>typeof value==='string'?JSON.parse(value):value;
module.exports={
 'POST /api/amazon-events/ingest':events.receive,
 'GET /api/amazon-events/status':async req=>{
  owner(req);const filter=scope.where(req.scope,'e');
  const connections=(await db.query('SELECT account_id,enabled,subscriptions,updated_at FROM amazon_event_connections e WHERE '+filter.text,filter.values)).rows.map(row=>({...row,subscriptions:parse(row.subscriptions)}));
  const rows=(await db.query('SELECT id,account_id,kind,event_at,received_at,status,attempts,error FROM amazon_event_inbox e WHERE '+filter.text+' ORDER BY id DESC LIMIT 30',filter.values)).rows;
  const counts=(await db.query('SELECT status,count(*) count FROM amazon_event_inbox e WHERE '+filter.text+' GROUP BY status',filter.values)).rows;
  return {mode:'bridge-preparation',awsConnected:false,types:events.types,connections,rows,counts,endpoint:'/api/amazon-events/ingest'};
 },
 'POST /api/admin/amazon-events':async(req,body)=>{
  owner(req);const account=scope.pick(req.scope,body.accountId),subscriptions=body.subscriptions||{};
  if(!subscriptions||typeof subscriptions!=='object'||Array.isArray(subscriptions)||Object.entries(subscriptions).some(([kind,id])=>!Object.hasOwn(events.types,kind)||typeof id!=='string'||id.length>200))throw fail(400,'بيانات اشتراكات غير صالحة');
  const enabled=body.enabled===true;
  if(enabled&&!Object.values(subscriptions).some(Boolean))throw fail(400,'التفعيل يحتاج اشتراك Amazon فعليًا ووسيط إرسال موثّقًا');
  const current=await settings.get('amazon-events:'+account.id);let token=current?.token;
  if(!token||body.rotate===true){token=crypto.randomBytes(32).toString('hex');await settings.set('amazon-events:'+account.id,{token});}
  await db.query('INSERT INTO amazon_event_connections(account_id,workspace_id,enabled,subscriptions) VALUES($1,$2,$3,$4) ON CONFLICT(account_id) DO UPDATE SET enabled=excluded.enabled,subscriptions=excluded.subscriptions,updated_at=now()',[account.id,req.scope.workspace.id,enabled,JSON.stringify(subscriptions)]);
  return {ok:true,...(body.rotate===true?{token}:{})};
 },
 'POST /api/admin/amazon-events/test':async(req,body)=>{owner(req);scope.pick(req.scope,body.accountId);const event=events.normalize(body.event);return {ok:true,kind:event.kind,message:'صيغة الحدث صحيحة؛ لم يتم إرسالها إلى Amazon أو تغيير بيانات العمل'};},
};
