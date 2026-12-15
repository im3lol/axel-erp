const store=require('../../repositories/data.repository');
const db=require('../../database/client');
const logic=require('@axel/domain');
const {parseReport,parseDelimited,KEY,KEEP_OLD,DATE_FIELD}=require('@axel/domain/src/importers');
const scopeRepository=require('../workspaces/repository');
const sheets=require('../../integrations/google-sheets');
const {fail,owner}=require('../../services/http');
const number=value=>{const n=Number(String(value).replace(/,/g,''));if(!Number.isFinite(n)||n<0)throw fail(400,'أدخل قيمة رقمية موجبة أو صفرًا');return n;};
module.exports={
 'POST /api/upload':async(req,body)=>{
  const account=scopeRepository.pick(req.scope,body.account);const parsed=parseReport(String(body.text||''));if(!parsed)throw fail(400,'لم يتم التعرف على صيغة تقرير Amazon');
  const result=await store.ingest(parsed.kind,parsed.rows.map(row=>({...row,account:account.name})),KEY[parsed.kind],KEEP_OLD[parsed.kind]);
  if(['orders','reimbursements'].includes(parsed.kind))await store.freezeOrderCosts();
  const dates=parsed.rows.map(row=>parsed.kind==='ledger'?logic.parseLedgerDate(row):logic.parseDate(row[DATE_FIELD[parsed.kind]])).filter(Boolean).sort();const period=dates.length?dates[0]+' → '+dates.at(-1):'';
  await db.query('INSERT INTO uploads(at,"user",kind,filename,added,updated,unchanged,period,workspace_id,account_id) VALUES(now(),$1,$2,$3,$4,$5,$6,$7,$8,$9)',[req.user.username,parsed.kind,String(body.filename||'report').slice(0,200),result.added,result.updated,result.unchanged,period,req.scope.workspace.id,account.id]);
  await store.refreshSummaries();return {kind:parsed.kind,period,...result};
 },
 'GET /api/uploads':async req=>{const filter=scopeRepository.where(req.scope);return {rows:(await db.query('SELECT * FROM uploads WHERE '+filter.text+' ORDER BY id DESC LIMIT 100',filter.values)).rows};},
 // Cost, price and opening quantity drive profit figures: owner only, like product-costs.
 'POST /api/products':async(req,body)=>{
  owner(req);const account=scopeRepository.pick(req.scope,body.account),sku=String(body.sku||'').trim();if(!sku)throw fail(400,'SKU مطلوب');
  if(await sheets.connected(req.scope.workspace.id))throw fail(409,'المنتجات مرتبطة بشيت؛ أضف المنتج من الشيت');
  if((await db.query("SELECT 1 FROM rows WHERE kind='product' AND account_id=$1 AND data->>'sku'=$2",[account.id,sku])).rowCount)throw fail(409,'SKU موجود بالفعل داخل هذا الحساب');
  const fields=Object.fromEntries(['fnsku','asin','name','country','link'].map(k=>[k,String(body[k]||'').trim().slice(0,5000)]));
  const id=await store.insertRow('product',{...fields,sku,account:account.name,quantity:number(body.quantity||0),cost:number(body.cost||0),price:number(body.price||0)},req.scope.workspace.id);return {id};
 },
 'POST /api/shipments':async(req,body)=>{
  const account=scopeRepository.pick(req.scope,body.account),date=logic.parseDate(body.date);if(!date)throw fail(400,'أدخل تاريخ الشحنة');
  const text=String(body.text||'').trim(),table=parseDelimited(text,text.includes('\t')?'\t':',').filter(r=>r.some(v=>logic.T(v)));
  if(!table.length)throw fail(400,'أدخل SKU والكمية');
  const header=table[0].map(v=>logic.T(v).toLowerCase());let sku=header.findIndex(v=>['sku','merchant sku'].includes(v)),qty=header.findIndex(v=>['quantity','qty','shipped','units'].includes(v));const rows=sku>=0&&qty>=0?table.slice(1):table;if(sku<0||qty<0){sku=0;qty=1;}
  const inventory=new Map((await store.derived([account.name])).inventory.map(p=>[p.sku,p]));let added=0;
  await db.transaction(async()=>{for(const row of rows){const key=logic.T(row[sku]),quantity=number(row[qty]||0);if(!key||!quantity)continue;const p=inventory.get(key)||{};await store.insertRow('shipment',{account:account.name,date,po:logic.T(body.po),sku:key,shipped:quantity,received:0,asin:p.asin||'',fnsku:p.fnsku||'',title:p.name||''},req.scope.workspace.id);added++;}});
  if(!added)throw fail(400,'لا توجد سطور صالحة');return {added};
 },
 'POST /api/edit':async(req,body)=>{
  const id=Number(body.id);if(!Number.isSafeInteger(id))throw fail(400,'معرّف السجل غير صالح');
  const kind={inventory:'product',shipments:'shipment',claims:'returns',reorder:'product'}[body.view];if(!kind)throw fail(400,'الصفحة غير قابلة للتعديل');
  const row=await scopeRepository.assertRow(req.scope,id,kind),data=store.parse(row.data);
  if(body.view==='inventory'){
   owner(req);
   if(await sheets.connected(req.scope.workspace.id))throw fail(409,'عدّل تكلفة المنتج من الشيت المرتبط');
   const field={start:'quantity',cost:'cost',price:'price'}[body.field];if(!field)throw fail(400,'الحقل غير قابل للتعديل');await store.freezeOrderCosts();await store.patchRow(kind,id,{[field]:number(body.value)});
  }else if(body.view==='shipments'){
   if(!['received','problem','po'].includes(body.field))throw fail(400,'الحقل غير قابل للتعديل');await store.patchRow(kind,id,{[body.field]:body.field==='po'?String(body.value).slice(0,200):number(body.value)});
  }else if(body.view==='claims'&&body.field==='note')await store.setNote('claim',row.ukey,String(body.value).slice(0,4000));
  else if(body.view==='reorder'&&body.field==='ordered')await store.setNote('reorder',data.account+'::'+data.sku,String(body.value).slice(0,4000));
  else throw fail(400,'الحقل غير قابل للتعديل');
  return {ok:true};
 },
 'POST /api/manual':async(req,body)=>{owner(req);const account=scopeRepository.pick(req.scope,body.account),date=logic.parseDate(body.date);if(!date)throw fail(400,'أدخل التاريخ');const id=await store.insertRow('manual',{account:account.name,date,amount:number(body.amount),description:String(body.description||'').slice(0,2000)},req.scope.workspace.id);return {id};},
};
