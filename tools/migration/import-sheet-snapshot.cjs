// Authenticated connector snapshot only; no Google credentials are copied or persisted.
const fs=require('node:fs');
const db=require('../../apps/api/src/database/client');
const {applySnapshot}=require('../../apps/api/src/services/sheet-products');
const config=require('../../apps/api/src/config');
async function main(){const text=fs.readFileSync(0,'utf8');if(text.length>20e6)throw Error('Snapshot too large');const snapshot=JSON.parse(text);const result=await applySnapshot(snapshot.workspaceId||config.defaultWorkspaceId,{...snapshot,mode:'connector-snapshot'});console.log(JSON.stringify({imported:result.rows,resolved:result.resolved,missingCosts:result.missingCosts,duplicates:result.duplicates}));}
main().then(()=>db.close()).catch(async e=>{console.error(e.message);await db.close();process.exit(1);});
