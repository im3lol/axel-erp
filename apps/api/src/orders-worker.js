const db=require('./database/client'),config=require('./config');
let stopping=false;for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{stopping=true;});
async function main(){
 const lock=await db.pool.connect();
 if(!(await lock.query("SELECT pg_try_advisory_lock(hashtext('orders-api-worker')) AS locked")).rows[0].locked)throw Error('Orders worker already running');
 const heartbeat=setInterval(()=>db.query("INSERT INTO worker_heartbeats VALUES('orders-api',now()) ON CONFLICT(name) DO UPDATE SET at=now()").catch(()=>{}),10000);
 try{while(!stopping){
  await db.query("INSERT INTO worker_heartbeats VALUES('orders-api',now()) ON CONFLICT(name) DO UPDATE SET at=now()");
  if(config.autoSync&&config.directOrders){try{await require('./integrations/orders-sync').run();}catch(e){console.error('Orders worker:',e.message);}}
  if(config.autoSync&&config.financesApi){try{await require('./integrations/finances-sync').run();}catch(e){console.error('Finances worker:',e.message);}}
  if(!stopping)await new Promise(resolve=>setTimeout(resolve,5000));
 }}finally{clearInterval(heartbeat);lock.release();await db.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
