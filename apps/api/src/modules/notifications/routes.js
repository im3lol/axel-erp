const db=require('../../database/client');
const scope=require('../workspaces/repository');
const store=require('../../repositories/data.repository');
const {fail,boundedNumber}=require('../../services/http');
module.exports={
 'GET /api/notifications/:id/target':async req=>{const t=await require('./target').resolve(req,req.params.id);const ids=t.detail.orderIds;const orderId=t.row.kind==='orders'&&t.accountId!=='all'?(t.detail.orderId||t.detail['amazon-order-id']||(Array.isArray(ids)&&new Set(ids).size===1?ids[0]:null)):null;return {page:t.page,workspaceId:t.workspaceId,accountId:t.accountId,...(orderId?{orderId}:{})};},
 'GET /api/notifications':async req=>{
  const after=boundedNumber(req.query.get('after'),0,0,Number.MAX_SAFE_INTEGER),before=boundedNumber(req.query.get('before'),Number.MAX_SAFE_INTEGER,1,Number.MAX_SAFE_INTEGER),limit=boundedNumber(req.query.get('limit'),100,1,100),since=boundedNumber(req.query.get('since'),0,0,Number.MAX_SAFE_INTEGER),filter=scope.where(req.scope,'n');
  const unreadOnly=req.query.get('unreadOnly')||'0';if(!['0','1'].includes(unreadOnly))throw fail(400,'فلتر الإشعارات غير صالح');
  const p=filter.values.length;
  // One snapshot keeps the menu, counters and new-event watermark consistent during sync writes.
  const result=(await db.query(`WITH scoped AS (
   SELECT n.id,n.at,n.account,n.kind,n.title,(n.detail - 'rowKeys' - 'orderIds') detail,(r.notification_id IS NOT NULL) is_read
   FROM notifications n LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=$${p+4}
   WHERE ${filter.text}
  ), selected AS (
   SELECT * FROM scoped WHERE id>$${p+1} AND id<$${p+2} AND (NOT $${p+5}::boolean OR NOT is_read)
   ORDER BY id DESC LIMIT $${p+3}
  ) SELECT
   (SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.id DESC),'[]'::jsonb) FROM selected s) rows,
   (SELECT count(*) FROM scoped WHERE NOT is_read) unread,
   (SELECT COALESCE(max(id),0) FROM scoped) "latestId",
   (SELECT count(*) FROM scoped WHERE id>$${p+6} AND NOT is_read) "newUnread",
   (SELECT jsonb_build_object('id',id,'title',title,'account',account,'kind',kind) FROM scoped WHERE id>$${p+6} AND NOT is_read ORDER BY id DESC LIMIT 1) "newestUnread"`,[...filter.values,after,before,limit,req.user.id,unreadOnly==='1',since])).rows[0];
  return {...result,rows:store.parse(result.rows),newestUnread:result.newestUnread?store.parse(result.newestUnread):null};
 },
 'POST /api/notifications/read':async(req,body)=>{
  const id=boundedNumber(body.id,0,0,Number.MAX_SAFE_INTEGER),filter=scope.where(req.scope,'n'),p=filter.values.length;
  if(body.all===true)await db.query(`INSERT INTO notification_reads(user_id,notification_id) SELECT $${p+1},n.id FROM notifications n WHERE ${filter.text} AND n.id<=$${p+2} ON CONFLICT DO NOTHING`,[...filter.values,req.user.id,id]);
  else{const row=(await db.query(`SELECT n.id FROM notifications n WHERE ${filter.text} AND n.id=$${p+1}`,[...filter.values,id])).rows[0];if(!row)throw fail(404,'الإشعار غير موجود في النطاق المختار');await db.query('INSERT INTO notification_reads VALUES($1,$2) ON CONFLICT DO NOTHING',[req.user.id,id]);}
  return {ok:true};
 },
};


