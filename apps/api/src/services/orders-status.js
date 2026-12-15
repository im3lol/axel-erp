const db=require('../database/client');
async function read(scope){
 const ids=scope.accounts.map(a=>a.id);
 const states=(await db.query(`SELECT a.id,a.name,s.status,s.cursor_at,s.last_success,s.last_attempt,s.next_run_at,s.error,
 (SELECT count(*) FROM amazon_order_snapshots p WHERE p.account_id=a.id AND p.error IS NOT NULL) AS review_count
 FROM amazon_accounts a LEFT JOIN amazon_orders_sync s ON s.account_id=a.id WHERE a.id=ANY($1::uuid[]) ORDER BY a.name`,[ids])).rows;
 const heartbeat=(await db.query("SELECT at FROM worker_heartbeats WHERE name='orders-api'")).rows[0]?.at||null;
 return {mode:'local-polling',intervalMs:300000,heartbeat,accounts:states};
}
module.exports={read};
