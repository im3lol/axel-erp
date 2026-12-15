const db=require('../../database/client');
const {fail}=require('../../services/http');
async function list(user){
 const workspaces=(await db.query(user.role==='owner'?'SELECT * FROM workspaces ORDER BY created_at,id':'SELECT w.* FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.created_at,w.id',user.role==='owner'?[]:[user.id])).rows;
 const accounts=(await db.query('SELECT id,workspace_id,name,marketplace,color FROM amazon_accounts WHERE workspace_id=ANY($1::uuid[]) ORDER BY name',[workspaces.map(w=>w.id)])).rows;
 return workspaces.map(w=>({...w,accounts:accounts.filter(a=>a.workspace_id===w.id)}));
}
async function resolve(user,query){
 const workspaces=await list(user);
 const workspaceId=query.get('workspace')||workspaces[0]?.id;
 const workspace=workspaces.find(w=>w.id===workspaceId||w.slug===workspaceId);
 if(!workspace)throw fail(403,'ليس لديك وصول إلى هذه الورك سبيس');
 const accountId=query.get('account');
 const account=accountId&&accountId!=='all'?workspace.accounts.find(a=>a.id===accountId):null;
 if(accountId&&accountId!=='all'&&!account)throw fail(403,'الحساب لا ينتمي إلى الورك سبيس المختارة');
 const accounts=account?[account]:workspace.accounts;
 return {workspace,account,accounts,names:accounts.map(a=>a.name)};
}
function where(scope,alias=''){const p=alias?alias+'.':'';return {text:p+'workspace_id=$1'+(scope.account?' AND '+p+'account_id=$2':''),values:scope.account?[scope.workspace.id,scope.account.id]:[scope.workspace.id]};}
function pick(scope,name){const account=name?scope.accounts.find(a=>a.id===name||a.name===name):scope.account;if(!account)throw fail(400,'اختر حساب Amazon من الورك سبيس الحالية');return account;}
async function assertRow(scope,id,kind){const filter=where(scope);const row=(await db.query('SELECT * FROM rows WHERE '+filter.text+' AND id=$'+(filter.values.length+1)+' AND kind=$'+(filter.values.length+2),[...filter.values,id,kind])).rows[0];if(!row)throw fail(404,'السجل غير موجود في الحساب المختار');return row;}
module.exports={list,resolve,where,pick,assertRow};
