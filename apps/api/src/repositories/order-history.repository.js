const db=require('../database/client');
const {orderEvent}=require('@axel/domain/src/order-history');
// Runs inside the caller's transaction, so a line and its history are written together.
async function record(events){
 const rows=events.filter(Boolean);if(!rows.length)return 0;
 await db.query(`INSERT INTO order_events(workspace_id,account_id,order_id,line_key,sku,source,change_type,amazon_time,changes)
  SELECT r.workspace_id,r.account_id,r.order_id,r.line_key,r.sku,r.source,r.change_type,r.amazon_time,r.changes
  FROM jsonb_to_recordset($1::jsonb) AS r(workspace_id uuid,account_id uuid,order_id text,line_key text,sku text,source text,change_type text,amazon_time timestamptz,changes jsonb)`,[JSON.stringify(rows)]);
 return rows.length;
}
async function list(accountId,orderId){
 return (await db.query('SELECT id,line_key,sku,source,change_type,amazon_time,recorded_at,changes FROM order_events WHERE account_id=$1 AND order_id=$2 ORDER BY id',[accountId,orderId])).rows;
}
module.exports={record,list,event:orderEvent};
