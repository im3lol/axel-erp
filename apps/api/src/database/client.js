const {Pool,types}=require('pg');
const {AsyncLocalStorage}=require('node:async_hooks');
const config=require('../config');
types.setTypeParser(20,value=>Number(value));
types.setTypeParser(1184,value=>new Date(value).toISOString());
// Raw report JSON is parsed at the repository boundary, never inside domain calculations.
types.setTypeParser(3802,value=>value);
const pool=new Pool({...config.database,max:10,connectionTimeoutMillis:10000,idleTimeoutMillis:30000});
pool.on('error',error=>console.error('PostgreSQL connection:',error.code || error.name));
const context=new AsyncLocalStorage();
// When this process last changed data (anything but a read): calculations from before it are never reused.
const writes={at:0};
const query=(text,values=[]) => {if(!/^\s*(SELECT|WITH\s[\s\S]*?\)\s*SELECT)\b/i.test(text))writes.at=Date.now();return (context.getStore() || pool).query(text,values);};
async function transaction(fn){
 if(context.getStore())return fn();
 writes.at=Date.now();
 const client=await pool.connect();
 try{await client.query('BEGIN');const value=await context.run(client,fn);await client.query('COMMIT');return value;}catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
module.exports={pool,query,transaction,writes,inTransaction:()=>!!context.getStore(),close:()=>pool.end()};
