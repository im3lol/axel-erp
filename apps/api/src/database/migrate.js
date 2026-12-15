const fs=require('node:fs/promises');
const path=require('node:path');
const db=require('./client');
async function migrate(){
 const dir=process.env.MIGRATIONS_DIR || path.resolve(__dirname,'../../../../database/migrations');
 await db.query('CREATE TABLE IF NOT EXISTS app_migrations(name text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())');
 for(const name of (await fs.readdir(dir)).filter(n=>n.endsWith('.sql')).sort()){
  if((await db.query('SELECT 1 FROM app_migrations WHERE name=$1',[name])).rowCount)continue;
  const sql=await fs.readFile(path.join(dir,name),'utf8');
  await db.transaction(async()=>{await db.query(sql);await db.query('INSERT INTO app_migrations(name) VALUES($1)',[name]);});
  console.log('Applied migration:',name);
 }
}
if(require.main===module)migrate().then(()=>db.close()).catch(error=>{console.error(error.message);process.exit(1);});
module.exports={migrate};
