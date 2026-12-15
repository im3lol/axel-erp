const events=require('./modules/events/service');
const db=require('./database/client');
const config=require('./config');
const amazon=require('./integrations/amazon');
const store=require('./repositories/data.repository');
let stopping=false;
for(const sig of ['SIGTERM','SIGINT'])process.on(sig,()=>{stopping=true;});
async function schedule(){
 await events.schedule();
 if(!config.autoSync)return;
 for(const w of (await db.query('SELECT id FROM workspaces')).rows){
  for(const[type,ms]of [['recent',config.pollIntervalMs],['full',config.syncIntervalMs],['backup',86400000]]){
   await db.query("INSERT INTO jobs(type,workspace_id) SELECT $1,$2 WHERE NOT EXISTS(SELECT 1 FROM jobs WHERE type=$1 AND workspace_id=$2 AND created_at>now()-($3::text||' milliseconds')::interval) ON CONFLICT DO NOTHING",[type,w.id,ms]);
  }
 }
}
async function main(){
 const lock=await db.pool.connect();
 if(!(await lock.query("SELECT pg_try_advisory_lock(hashtext('amazon-worker')) locked")).rows[0].locked)throw Error('Another Amazon worker owns the lock');
 await db.query("UPDATE jobs SET status='interrupted',finished_at=now(),error='Worker restarted; enqueue to retry' WHERE status='running' AND type<>'backup'");await amazon.recover();await events.recover();
 await store.refreshSummaries();
 const heartbeat=setInterval(()=>db.query("INSERT INTO worker_heartbeats VALUES('amazon',now()) ON CONFLICT(name) DO UPDATE SET at=now()").catch(e=>console.error('Heartbeat failed',e.code)),10000);
 try{while(!stopping){
  await schedule();
  const job=await db.transaction(async()=>{const row=(await db.query("SELECT * FROM jobs WHERE status='queued' AND type<>'backup' ORDER BY CASE WHEN requested_by IS NULL THEN 1 ELSE 0 END,id FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];if(row)await db.query("UPDATE jobs SET status='running',started_at=now() WHERE id=$1",[row.id]);return row;});
  if(!job){await new Promise(resolve=>setTimeout(resolve,2000));continue;}
  try{const accounts=(await db.query('SELECT name FROM amazon_accounts WHERE workspace_id=$1 AND ($2::uuid IS NULL OR id=$2)',[job.workspace_id,job.account_id])).rows.map(a=>a.name);const options={workspaceId:job.workspace_id,accounts,accountOnly:!!job.account_id};
   if(job.type==='event-sync')await events.processBatch(job,()=>amazon.syncRecent('Amazon event',{...options,strict:true}));else if(job.type==='full')await amazon.syncAll('Worker',options);else await amazon.syncRecent('Periodic polling',options);
   await db.query("UPDATE jobs SET status='completed',finished_at=now() WHERE id=$1",[job.id]);
  }catch(e){await db.query("UPDATE jobs SET status='failed',finished_at=now(),error=$2 WHERE id=$1",[job.id,String(e.message).slice(0,1000)]);await store.notify('','sync-error','فشلت مهمة المزامنة',{jobId:job.id},job.workspace_id);}
 }}finally{clearInterval(heartbeat);lock.release();await db.pool.end();}
}
main().catch(e=>{console.error('Worker stopped',e.message);process.exit(1);});

