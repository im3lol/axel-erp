const db=require('../../database/client');
const scope=require('../workspaces/repository');
const store=require('../../repositories/data.repository');
const{fail}=require('../../services/http');
const pages={orders:'orders',shipment:'shipments',fbastock:'inventory',listing:'inventory',products:'sheet-costs',product:'sheet-costs',transactions:'transactions',returns:'returns',ledger:'ledger',reimbursements:'reimbursements',removals:'removals','sync-error':'sync','sync-complete':'sync'};
async function resolve(req,id){
 if(!/^\d+$/.test(String(id)))throw fail(400,'رقم الإشعار غير صالح');
 const filter=scope.where(req.scope,'n');
 const row=(await db.query('SELECT n.*,a.id AS target_account FROM notifications n LEFT JOIN amazon_accounts a ON a.id=n.account_id WHERE '+filter.text+' AND n.id=$'+(filter.values.length+1),[...filter.values,id])).rows[0];
 if(!row)throw fail(404,'الإشعار غير موجود في النطاق المختار');
 return {row,detail:store.parse(row.detail)||{},page:pages[row.kind]||'sync',workspaceId:row.workspace_id,accountId:row.target_account||'all'};
}
async function restrict(data,req){
 const id=req.query.get('notification');if(!id)return data;
 const target=await resolve(req,id);if(target.page!==data.name&&!(target.page==='sync'&&['sync-jobs','sync-logs'].includes(data.name)))throw fail(400,'الإشعار يخص صفحة أخرى');
 const keys=Array.isArray(target.detail.rowKeys)?new Set(target.detail.rowKeys):null;
 const orderId=target.detail.orderId||target.detail['amazon-order-id'];
 const orders=Array.isArray(target.detail.orderIds)&&target.detail.orderIds.length?new Set(target.detail.orderIds):null;
 const rows=data.rows.filter(row=>(!target.row.account||row.account===target.row.account)&&(orders?orders.has(row.orderId):!keys||keys.has(row.ukey))&&(!orderId||row.orderId===orderId)&&(data.name!=='sync-jobs'||!target.detail.jobId||row.id===target.detail.jobId));
 return {...data,rows,notification:{id:target.row.id,title:target.row.title,exact:!!(keys||orderId||orders)}};
}
module.exports={resolve,restrict};
