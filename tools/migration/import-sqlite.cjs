const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const db=require('../../apps/api/src/database/client');
const config=require('../../apps/api/src/config');
const {migrate}=require('../../apps/api/src/database/migrate');
const TABLES=['users','sessions','rows','notes','uploads','settings','notifications','notification_reads','sync_runs','sync_logs','amazon_reports','account_summaries'];
const quote=name=>'"'+name.replace(/"/g,'""')+'"';
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
const checksum=rows=>{const hash=crypto.createHash('sha256');for(const row of rows)hash.update(JSON.stringify(canonical(row))+'\n');return hash.digest('hex');};
async function main(){
 await migrate();
 if((await db.query('SELECT 1 FROM rows LIMIT 1')).rowCount||(await db.query('SELECT 1 FROM users LIMIT 1')).rowCount)throw Error('Target contains business data; import requires an empty database');
 const sourceFile=process.env.LEGACY_DB || '/legacy/data/app.db';
 const snapshot=path.join(os.tmpdir(),'axel-import-'+crypto.randomUUID()+'.db');
 // Offline WAL databases may need a writable SHM file even for a read-only connection.
 // Copy only after the legacy application has stopped; never modify the original volume.
 const offline=process.env.LEGACY_OFFLINE==='1';
 const input=offline?path.join(os.tmpdir(),'axel-source-'+crypto.randomUUID()+'.db'):sourceFile;
 if(offline){fs.copyFileSync(sourceFile,input);if(fs.existsSync(sourceFile+'-wal'))fs.copyFileSync(sourceFile+'-wal',input+'-wal');}
 const source=new DatabaseSync(input,{readOnly:!offline});
 try{source.exec("VACUUM INTO '"+snapshot.replace(/'/g,"''")+"'");}finally{source.close();if(offline)for(const suffix of ['','-wal','-shm'])fs.rmSync(input+suffix,{force:true});}
 const sqlite=new DatabaseSync(snapshot,{readOnly:true});
 const manifest={tables:{},sourceFile:'legacy SQLite snapshot'};
 try{
  if(sqlite.prepare('PRAGMA integrity_check').get().integrity_check!=='ok')throw Error('Legacy SQLite integrity check failed');
  const keys=process.env.LEGACY_KEYS || '/legacy/data/settings.key';
  if(sqlite.prepare('SELECT count(*) n FROM settings').get().n){if(!fs.existsSync(keys))throw Error('Missing legacy encryption key');fs.mkdirSync(config.keysDir,{recursive:true});const destination=path.join(config.keysDir,'settings.key');if(fs.existsSync(destination)&&!crypto.timingSafeEqual(fs.readFileSync(destination),fs.readFileSync(keys)))throw Error('Destination encryption key differs; refusing overwrite');if(!fs.existsSync(destination))fs.copyFileSync(keys,destination);fs.chmodSync(destination,0o600);}
  await db.transaction(async()=>{
   for(const table of TABLES){
    const columns=(await db.query('SELECT column_name,data_type,udt_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2 ORDER BY ordinal_position',['public',table])).rows;
    const original=new Set(sqlite.prepare('PRAGMA table_info('+quote(table)+')').all().map(c=>c.name));
    const selected=columns.filter(c=>original.has(c.column_name));
    const names=selected.map(c=>c.column_name);
    const order=original.has('id')?'id':table==='notes'?'kind,ukey':table==='notification_reads'?'user_id,notification_id':table==='sessions'?'token':table==='settings'?'name':table==='amazon_reports'?'job_key':'account';
    const rows=sqlite.prepare('SELECT '+names.map(quote).join(',')+' FROM '+quote(table)+' ORDER BY '+order).all().map(row=>{
     const result={...row};
     for(const column of selected){const value=result[column.column_name];if(value===null)continue;if(column.udt_name==='jsonb')result[column.column_name]=JSON.parse(value);else if(column.data_type==='timestamp with time zone')result[column.column_name]=new Date(value).toISOString();}
     if(table==='sync_runs'&&result.status==='running'){result.status='interrupted';result.finished_at=new Date().toISOString();}
     return result;
    });
    const fields=selected.map(c=>quote(c.column_name)+' '+(c.udt_name==='jsonb'?'jsonb':c.data_type==='timestamp with time zone'?'timestamptz':c.udt_name==='int8'?'bigint':c.udt_name==='int4'?'integer':'text')).join(',');
    for(let offset=0;offset<rows.length;offset+=1000)await db.query('INSERT INTO '+quote(table)+' ('+names.map(quote).join(',')+') SELECT '+names.map(quote).join(',')+' FROM jsonb_to_recordset($1::jsonb) AS source('+fields+')',[JSON.stringify(rows.slice(offset,offset+1000))]);
    const readback=(await db.query('SELECT '+names.map(quote).join(',')+' FROM '+quote(table)+' ORDER BY '+order)).rows.map(row=>Object.fromEntries(selected.map(c=>[c.column_name,c.udt_name==='jsonb'&&row[c.column_name]!==null?JSON.parse(row[c.column_name]):row[c.column_name]])));
    const expected=checksum(rows),actual=checksum(readback);if(rows.length!==readback.length||expected!==actual)throw Error('Readback verification failed: '+table);
    manifest.tables[table]={rows:rows.length,sha256:expected};
    if(original.has('id')){const maximum=rows.reduce((n,r)=>Math.max(n,r.id),0);await db.query('SELECT setval(pg_get_serial_sequence($1,$2),$3,$4)',[table,'id',maximum||1,maximum>0]);}
    console.log('Verified '+table+': '+rows.length+' rows');
   }
   await db.query("UPDATE rows r SET account_id=a.id,workspace_id=a.workspace_id FROM amazon_accounts a WHERE r.data->>'account'=a.name");
   await db.query('UPDATE notifications n SET account_id=a.id,workspace_id=a.workspace_id FROM amazon_accounts a WHERE n.account=a.name');
   await db.query("INSERT INTO workspace_members(workspace_id,user_id,role) SELECT $1,id,CASE WHEN role='owner' THEN 'owner' ELSE 'member' END FROM users ON CONFLICT DO NOTHING",[config.defaultWorkspaceId]);
   const sourceHash=crypto.createHash('sha256').update(fs.readFileSync(snapshot)).digest('hex');
   await db.query('INSERT INTO legacy_imports(source_sha256,manifest) VALUES($1,$2)',[sourceHash,JSON.stringify(manifest)]);
  });
  const sourceSettings=sqlite.prepare('SELECT name FROM settings').all();
  const settings=require('../../apps/api/src/repositories/settings.repository');
  for(const row of sourceSettings)await settings.get(row.name);
  console.log(JSON.stringify({verified:true,tables:Object.keys(manifest.tables).length,businessRows:manifest.tables.rows.rows,encryptionVerified:true}));
 }finally{sqlite.close();fs.unlinkSync(snapshot);await db.close();}
}
main().catch(error=>{console.error(error.message);process.exit(1);});
