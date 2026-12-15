const db=require('./database/client'),sheets=require('./integrations/google-sheets');
let stopping=false;for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;});
async function main(){
 while(!stopping){
  await db.query("INSERT INTO worker_heartbeats VALUES('sheets',now()) ON CONFLICT(name) DO UPDATE SET at=now()");
  for(const workspace of (await db.query('SELECT id FROM workspaces')).rows){
   if(stopping)break;
   try{if(await sheets.connected(workspace.id))await sheets.syncProducts(workspace.id,{daily:true});}catch{console.error('Daily sheet refresh failed; retry scheduled');}
  }
  if(!stopping)await new Promise(resolve=>setTimeout(resolve,30000));
 }
 await db.close();
}
main().catch(e=>{console.error('Sheets worker stopped:',e.code||e.name);process.exitCode=1;});
