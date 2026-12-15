const db=require('../database/client'),store=require('../repositories/data.repository');
const cairoDay=at=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
async function run(workspaceId,pull,{daily=false,now=new Date().toISOString()}={}){
 const outcome=await db.transaction(async()=>{
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['daily-sheets:'+workspaceId]);
  await db.query('INSERT INTO sheet_daily_sync(workspace_id) VALUES($1) ON CONFLICT DO NOTHING',[workspaceId]);
  const state=(await db.query('SELECT * FROM sheet_daily_sync WHERE workspace_id=$1 FOR UPDATE',[workspaceId])).rows[0];
  if(daily&&(state.last_success&&cairoDay(state.last_success)===cairoDay(now)||state.retry_after&&Date.parse(state.retry_after)>Date.parse(now)))return {skipped:true};
  await db.query('UPDATE sheet_daily_sync SET last_attempt=$2 WHERE workspace_id=$1',[workspaceId,now]);
  await db.query('SAVEPOINT sheet_read');
  try{
   const result=await pull();
   await db.query("UPDATE sheet_daily_sync SET status='completed',last_success=$2,retry_after=NULL,error=NULL,summary=$3::jsonb WHERE workspace_id=$1",[workspaceId,now,JSON.stringify(result)]);
   return {result};
  }catch(error){
   await db.query('ROLLBACK TO SAVEPOINT sheet_read');store.invalidate();
   // Do not expose Google response details/keys in notifications or public state.
   const message='تعذّر تحديث تكلفة Google Sheets؛ البيانات السابقة محفوظة. راجع الاتصال والمشاركة والأعمدة، وستتم المحاولة بعد 15 دقيقة.';
   await db.query("UPDATE sheet_daily_sync SET status='failed',error=$2,retry_after=$3 WHERE workspace_id=$1",[workspaceId,message,new Date(Date.parse(now)+900000).toISOString()]);
   await store.notify('','sync-error','فشل تحديث تكلفة Google Sheets',{message},workspaceId);
   return {error:message};
  }
 });
 if(outcome.error)throw Error(outcome.error);return outcome;
}
module.exports={run,cairoDay};
