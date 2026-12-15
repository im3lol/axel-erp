const {DatabaseSync}=require('node:sqlite');
const crypto=require('node:crypto');
const fs=require('node:fs');
const db=require('../../apps/api/src/database/client');
const store=require('../../apps/api/src/repositories/data.repository');
const logic=require('@axel/domain');
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
async function main(){
 const file=process.env.LEGACY_DB||'/legacy/data/app.db',copy='/tmp/axel-reconcile-'+crypto.randomUUID()+'.db';
 fs.copyFileSync(file,copy);if(fs.existsSync(file+'-wal'))fs.copyFileSync(file+'-wal',copy+'-wal');
 const sqlite=new DatabaseSync(copy);
 try{
  const source={products:[],shipments:[],manual:[],orders:[],returns:[],transactions:[],reimbursements:[],removals:[],fbastock:[],listing:[],ledger:[],orderCosts:new Map(sqlite.prepare("SELECT ukey,value FROM notes WHERE kind='order-cost'").all().map(r=>[r.ukey,+r.value]))};
  for(const row of sqlite.prepare('SELECT * FROM rows ORDER BY id').all())source[{product:'products',shipment:'shipments'}[row.kind]||row.kind]?.push({...JSON.parse(row.data),id:row.id,ukey:row.ukey});
  for(const names of [['Axel'],['Novena'],['Axel','Novena']]){
   const input=Object.fromEntries(Object.entries(source).map(([k,v])=>[k,k==='orderCosts'?v:v.filter(r=>names.includes(r.account))]));
   const expected=logic.build(input),actual=await store.derived(names);
   if(hash(expected)!==hash(actual))throw Error('Derived rows differ for '+names.join('+'));
   const from='2024-11-02',to=new Date().toISOString().slice(0,10);
   if(hash(logic.dashboard(expected,from,to))!==hash(logic.dashboard(actual,from,to)))throw Error('Financial totals differ');
   console.log('Reconciled derived rows and financial metrics: '+names.join(' + '));
  }
  console.log('Business reconciliation passed');
 }finally{sqlite.close();for(const suffix of ['','-wal','-shm'])fs.rmSync(copy+suffix,{force:true});await db.close();}
}
main().catch(e=>{console.error(e.message);process.exit(1);});
