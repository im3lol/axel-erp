const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const scopes=require('../workspaces/repository');
const {fail,finance}=require('../../services/http');
const {productLifecycle}=require('@axel/domain/src/product-lifecycle');
const {normalizeTransaction,accountExpenses}=require('@axel/domain/src/finances-api');
const day=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(Date.parse(value+'T00:00:00Z'))?value:null;
module.exports={
 'GET /api/products/lifecycle':async req=>{
  const sku=String(req.query.get('sku')||'').trim();if(!sku||sku.length>200||/[\u0000-\u001f]/.test(sku))throw fail(400,'كود المنتج غير صالح');
  const account=scopes.pick(req.scope);
  const result=productLifecycle(await store.derived([account.name]),{account:account.name,sku});
  if(!result.found)throw fail(404,'المنتج غير موجود في الحساب المختار');
  return {...result,account:{id:account.id,name:account.name},workspaceId:req.scope.workspace.id,sources:await require('../../services/source-freshness').read({...req.scope,names:[account.name]},['shipments','orders','returns','reimbursements','removals','ledger','inventory'])};
 },
 'GET /api/amazon-expenses':async req=>{
  finance(req);
  const from=day(req.query.get('from')),to=day(req.query.get('to'));if(!from||!to||from>to)throw fail(400,'اختر فترة زمنية صحيحة');
  const ids=req.scope.accounts.map(a=>a.id);
  const rows=(await db.query(`SELECT account_id,payload FROM amazon_finance_transactions WHERE account_id=ANY($1::uuid[]) AND transaction_type NOT IN ('Shipment','Refund') AND posted_at>=$2::date AND posted_at<$3::date+1 ORDER BY posted_at`,[ids,from,to])).rows;
  const records=rows.map(row=>({account:row.account_id,record:normalizeTransaction(store.parse(row.payload))})).filter(x=>x.record);
  const byAccount=req.scope.accounts.map(account=>({id:account.id,name:account.name,...accountExpenses(records.filter(x=>x.account===account.id).map(x=>x.record))}));
  const coverage=(await db.query('SELECT a.name,s.last_success,s.status,s.error,(SELECT min(posted_at) FROM amazon_finance_transactions t WHERE t.account_id=a.id) AS first_posted FROM amazon_accounts a LEFT JOIN amazon_finance_sync s ON s.account_id=a.id WHERE a.id=ANY($1::uuid[]) ORDER BY a.name',[ids])).rows;
  return {from,to,...accountExpenses(records.map(x=>x.record)),byAccount:byAccount.map(({lines,...rest})=>rest),coverage};
 },
};
