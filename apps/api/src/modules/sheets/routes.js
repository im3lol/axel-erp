const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const sheets=require('../../integrations/google-sheets');
const scope=require('../workspaces/repository');
const config=require('../../config');
module.exports={
 'GET /api/sheets/status':async req=>{
  const connection=await sheets.connection(req.scope.workspace.id),notes=await store.getNotes('product-source');
  const raw=notes.get(req.scope.workspace.id)||(req.scope.workspace.id===config.defaultWorkspaceId?notes.get('snapshot'):null),snapshot=raw?JSON.parse(raw):null;
  const filter=scope.where(req.scope);const rows=(await db.query("SELECT data FROM rows WHERE kind='product' AND "+filter.text+" AND data->>'costSource' LIKE 'Google Sheets%'",filter.values)).rows.map(r=>store.parse(r.data));
  // ASINs whose sheet rows still disagree on cost (after any country/manual choice), so the page can point straight at them.
  const policies=(await store.derived(req.scope.names)).costPolicies||[],conflicts=new Set(),reference=require('@axel/domain/src/cost-reference');
  for(const account of new Set(rows.map(r=>r.account))){const own=rows.filter(r=>r.account===account),resolve=reference.createCostReference(own,[],policies.filter(r=>r.account===account));for(const r of own)if(r.asin&&resolve(r.sku,r.asin,r.fnsku).costReason==='تكاليف مختلفة لنفس ASIN')conflicts.add(r.asin);}
  const sourceId=snapshot?.sheetId||connection.sheetId,tab=snapshot?.tab||connection.tab;
  const schedule=(await db.query('SELECT last_success,last_attempt,retry_after,status,error,summary FROM sheet_daily_sync WHERE workspace_id=$1',[req.scope.workspace.id])).rows[0]||null;
  return {schedule:schedule?{...schedule,summary:store.parse(schedule.summary),timeZone:'Africa/Cairo'}:{status:'pending',timeZone:'Africa/Cairo'},automatic:!!(connection.enabled&&connection.key),configured:!!connection.key,source:{sheetId:sourceId,tab,gid:snapshot?.gid??null,url:sourceId?'https://docs.google.com/spreadsheets/d/'+sourceId+'/edit'+(snapshot?.gid!=null?'#gid='+snapshot.gid:''):null},snapshotAt:snapshot?.at||snapshot?.syncedAt||null,mode:snapshot?.mode||'connector-snapshot',rows:rows.length,missingCosts:rows.filter(r=>r.costKnown===false).length,countries:[...new Set(rows.map(r=>r.country))].filter(Boolean).map(country=>({country,count:rows.filter(r=>r.country===country).length})),duplicates:snapshot?.duplicates||0,conflictingAsins:[...conflicts].sort(),origins:snapshot?.origins||{},costColumn:'Office Price (P)',costCurrency:'EGP'};
 },
};
