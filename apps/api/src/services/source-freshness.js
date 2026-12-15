const db=require('../database/client');
const config=require('../config');
const labels={stock:'المخزون',orders:'الطلبات',returns:'المرتجعات',reimbursements:'التعويضات',removals:'الإزالات',shipments:'الشحنات الواردة',ledger:'حركة المخزون',settlements:'التسويات',prices:'الأسعار',finances:'المعاملات المالية المباشرة'};
const viewKinds={forecast:['orders','returns','reimbursements','settlements'],sales:['orders'],inventory:['stock','prices'],orders:['orders'],returns:['returns'],claims:['returns','reimbursements'],refunds:['returns','settlements'],losses:['returns'],reimbursements:['reimbursements'],'warehouse-claims':['ledger','reimbursements','stock'],'amazon-payments':['settlements','finances'],unreimbursed:['shipments','ledger','returns','reimbursements','settlements','stock'],'business-report':['orders','finances','returns','reimbursements','settlements','stock','shipments','ledger'],removals:['removals'],shipments:['shipments'],ledger:['ledger'],reorder:['stock'],transactions:['settlements'],dashboard:['orders','finances','returns','reimbursements','settlements','stock','prices','shipments'],goods:['stock','prices','orders','shipments','returns','ledger'],monthly:['orders','returns','reimbursements','settlements']};
const normalize=kind=>kind==='transactions'?'settlements':kind;
async function record(account,kind,ok){
 kind=normalize(kind);if(!labels[kind])return;
 const at=new Date().toISOString(),key=account+'|'+kind;
 await db.query(`INSERT INTO notes(kind,ukey,value) VALUES('source-refresh',$1,$2) ON CONFLICT(kind,ukey) DO UPDATE SET value=jsonb_build_object('lastAttempt',$3::text,'lastSuccess',CASE WHEN $4::boolean THEN $3::text ELSE (notes.value::jsonb->>'lastSuccess') END,'ok',$4::boolean)::text`,[key,JSON.stringify({lastAttempt:at,lastSuccess:ok?at:null,ok}),at,ok]);
}
async function read(scope,view=null,now=Date.now()){
 const kinds=Array.isArray(view)?[...new Set(view.flatMap(name=>viewKinds[name]||[]))]:viewKinds[view]||(!view?Object.keys(labels):[]);if(!kinds.length||!scope.names.length)return [];
 const keys=scope.names.flatMap(account=>kinds.flatMap(kind=>[account+'|'+kind,account+'|'+kind+'-success']));
 const rows=(await db.query("SELECT kind,ukey,value FROM notes WHERE kind IN ('source-refresh','poll') AND ukey=ANY($1::text[])",[keys])).rows;
 const values=new Map(rows.map(row=>[row.kind+':'+row.ukey,row.value]));
 const direct=config.directOrders&&kinds.includes('orders')&&scope.accounts?.length?(await db.query('SELECT a.name,s.last_success,s.last_attempt,s.status,s.error FROM amazon_orders_sync s JOIN amazon_accounts a ON a.id=s.account_id WHERE a.id=ANY($1::uuid[])',[scope.accounts.map(a=>a.id)])).rows:[];
 return scope.names.flatMap(account=>kinds.map(kind=>{
  let data=null;try{data=JSON.parse(values.get('source-refresh:'+account+'|'+kind)||'null');}catch{}
  const api=kind==='orders'?direct.find(a=>a.name===account):null;
  // 'review': fetching works, but some orders were held back for a matching check; that is not a failed check.
  if(api)data={lastSuccess:api.last_success,lastAttempt:api.last_attempt,ok:api.status!=='failed',review:api.status==='review'?api.error||'طلبات تحتاج مراجعة المطابقة':null};
  const lastSuccess=data?.lastSuccess||(!api&&values.get('poll:'+account+'|'+kind+'-success'))||null;
  const maxAgeMs=kind==='shipments'||kind==='ledger'?config.syncIntervalMs*2:kind==='prices'?7200000:['returns','reimbursements','removals','settlements','finances'].includes(kind)?3600000:config.pollIntervalMs*3;
  const state=data?.ok===false?'failed':data?.review?'review':!lastSuccess||!Number.isFinite(Date.parse(lastSuccess))?'unknown':now-Date.parse(lastSuccess)>maxAgeMs?'stale':'fresh';
  return{account,accountId:scope.accounts?.find(item=>item.name===account)?.id||null,workspaceId:scope.workspace?.id||null,kind,label:labels[kind],lastSuccess,lastAttempt:data?.lastAttempt||null,state,review:data?.review||null,expectedWithinMs:maxAgeMs,source:api?'Amazon Orders API 2026 · تشغيل محلي':'Amazon SP-API'};
 }));
}
module.exports={record,read};
