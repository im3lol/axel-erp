const db=require('../database/client');
const store=require('../repositories/data.repository');
const model=require('@axel/domain/src/manual-expenses');
// The owner's manual-expenses Google Sheet -> kind 'manual' rows (data.source 'Google Sheets manual'). Each read
// replaces the previous sheet rows of the workspace; expenses typed into Axel by hand are never touched. A row
// without an account is split equally between the workspace's accounts (see packages/domain/src/manual-expenses.js).
// `values` can be passed in (tests); otherwise the sheet is read. null means the sheet is not configured.
async function syncManualExpenses(workspaceId,{values}={}){
 if(values===undefined)values=await require('../integrations/google-sheets').readManualExpenses(workspaceId);
 if(values===null)return null;
 const accounts=(await db.query('SELECT name FROM amazon_accounts WHERE workspace_id=$1 ORDER BY name',[workspaceId])).rows.map(r=>r.name);
 const rows=model.parse(values,{accounts});
 await store.replaceSourceRows('manual',workspaceId,model.SOURCE,rows);
 const r2=x=>Math.round((x+Number.EPSILON)*100)/100;
 return {lines:new Set(rows.map(r=>r.sourceRow)).size,total:r2(rows.reduce((n,r)=>n+r.amount,0)),byAccount:Object.fromEntries(accounts.map(a=>[a,r2(rows.filter(r=>r.account===a).reduce((n,r)=>n+r.amount,0))]))};
}
module.exports={syncManualExpenses};
