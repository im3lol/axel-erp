const db=require('../../database/client');
const config=require('../../config');
const store=require('../../repositories/data.repository');
const {owner}=require('../../services/http');
module.exports={
 'POST /api/sync':async(req,body)=>{owner(req);if(config.directOrders)await db.query("UPDATE amazon_orders_sync SET next_run_at=LEAST(next_run_at,now()) WHERE account_id=ANY($1::uuid[]) AND status<>'failed'",[req.scope.accounts.map(a=>a.id)]);const type=body.mode==='recent'?'recent':'full';const row=(await db.query("INSERT INTO jobs(type,workspace_id,account_id,requested_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",[type,req.scope.workspace.id,req.scope.account?.id||null,req.user.id])).rows[0];return {queued:true,jobId:row?.id||null};},
 'GET /api/sync/status':async req=>{
  const directOrders=await require('../../services/orders-status').read(req.scope);
  const wid=req.scope.workspace.id,aid=req.scope.account?.id||null;
  const jobs=(await db.query('SELECT id,type,status,created_at,started_at,finished_at,error,account_id FROM jobs WHERE workspace_id=$1 AND ($2::uuid IS NULL OR account_id=$2) ORDER BY id DESC LIMIT 20',[wid,aid])).rows;
  const last=(await db.query('SELECT * FROM sync_runs WHERE workspace_id=$1 AND ($2::text IS NULL OR $2=ANY(account_filter)) ORDER BY id DESC LIMIT 1',[wid,req.scope.account?.name||null])).rows[0];
  const logs=last?(await db.query('SELECT at,account,text,ok FROM sync_logs WHERE run_id=$1 AND (account=ANY($2::text[]) OR account=\'\') ORDER BY id DESC LIMIT 100',[last.id,req.scope.names])).rows.reverse():[];
  return {directOrders,jobs,last,logs,heartbeat:(await db.query("SELECT at FROM worker_heartbeats WHERE name='amazon'")).rows[0]?.at||null,pollIntervalMs:config.pollIntervalMs};
 },
 'GET /api/data-status':async req=>{const rows=(await db.query('SELECT account,computed_at,data FROM account_summaries WHERE account=ANY($1::text[]) ORDER BY account',[req.scope.names])).rows;return {accounts:rows.map(r=>({...r,data:store.parse(r.data)})),sources:await require('../../services/source-freshness').read(req.scope)};},
};

