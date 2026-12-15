const crypto=require('node:crypto');
const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const scopes=require('../workspaces/repository');
const {owner,fail}=require('../../services/http');
const {createCostReference}=require('@axel/domain/src/cost-reference');
const policy=row=>row?{mode:row.mode,country:row.country,manualCost:row.manual_cost==null?null:Number(row.manual_cost),manualNote:row.manual_note,version:row.version,updatedAt:row.updated_at}:{mode:'auto',country:'',manualCost:null,manualNote:'',version:0,updatedAt:null};
async function context(req){
 const account=scopes.pick(req.scope,req.query.get('account')),asin=String(req.params.asin||'').trim();
 if(!/^[A-Z0-9]{10}$/i.test(asin))throw fail(400,'ASIN غير صالح');
 const products=(await db.query("SELECT data FROM rows WHERE workspace_id=$1 AND account_id=$2 AND kind='product' AND data->>'asin'=$3 ORDER BY id",[req.scope.workspace.id,account.id,asin])).rows.map(r=>store.parse(r.data));
 const d=await store.derived([account.name]);
 if(!products.length&&!['inventory','orders','returns','reimbursements','shipments','removals'].some(k=>(d[k]||[]).some(r=>r.asin===asin)))throw fail(404,'المنتج غير موجود داخل الحساب المختار');
 const selection=policy((await db.query('SELECT * FROM product_cost_policies WHERE workspace_id=$1 AND account_id=$2 AND asin=$3',[req.scope.workspace.id,account.id,asin])).rows[0]);
 const offers=products.filter(p=>p.source!=='amazon').map(p=>({country:String(p.country||'').trim(),cost:p.costKnown===false||p.cost==null||String(p.cost).trim()===''||!Number.isFinite(Number(p.cost))||Number(p.cost)<0?null:Number(p.cost),sku:p.sku||'',fnsku:p.fnsku||'',originalPrice:p.orig_price??null,foreignCurrency:p.foreignCurrency||'',source:p.costSource||'مرجع المنتجات',sourceRow:p.sourceRow||null,sourceTab:p.sourceTab||'',capturedAt:p.costCapturedAt||null}));
 const sourceRevision=crypto.createHash('sha256').update(JSON.stringify(offers.map(({capturedAt,...r})=>r))).digest('hex');
 const countries=[...new Set(offers.map(p=>p.country))].map(country=>{const costs=[...new Set(offers.filter(p=>p.country===country&&Number.isFinite(p.cost)&&p.cost>=0).map(p=>p.cost))];return{country,rows:offers.filter(p=>p.country===country).length,cost:costs.length===1?costs[0]:null,selectable:!!country&&costs.length===1,status:costs.length>1?'أكثر من تكلفة؛ استخدم تكلفة يدوية معتمدة':costs.length?'تكلفة متاحة':'تكلفة غير متاحة'};});
 const resolved=createCostReference(products,[],[{asin,...selection}])('',asin);
 return {account,asin,products,selection,offers,countries,sourceRevision,resolved};
}
async function read(req){
 const c=await context(req);
 const history=(await db.query('SELECT h.after_state,h.changed_at,u.name FROM product_cost_policy_history h LEFT JOIN users u ON u.id=h.changed_by WHERE h.workspace_id=$1 AND h.account_id=$2 AND h.asin=$3 ORDER BY h.id DESC LIMIT 10',[req.scope.workspace.id,c.account.id,c.asin])).rows.map(r=>({selection:store.parse(r.after_state),at:r.changed_at,by:r.name||'مستخدم النظام'}));
 return {asin:c.asin,account:{id:c.account.id,name:c.account.name},currency:'EGP',selection:c.selection,offers:c.offers,countries:c.countries,sourceRevision:c.sourceRevision,effective:{cost:c.resolved.costKnown?c.resolved.cost:null,basis:c.resolved.costBasis,reason:c.resolved.costReason},canEdit:req.user.role==='owner',history};
}
async function save(req,body){
 owner(req);if(!['auto','country','manual'].includes(body.mode))throw fail(400,'اختر مصدر التكلفة');
 if(!Number.isInteger(body.version)||body.version<0)throw fail(400,'حدّث بيانات التكلفة قبل الحفظ');
 try{await db.transaction(async()=>{
  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',['google-products:'+req.scope.workspace.id]);
  await db.query("SELECT pg_advisory_xact_lock(hashtext('product-cost-reference'))");
  store.invalidate();const c=await context(req);
  if(c.selection.version!==body.version||c.sourceRevision!==body.sourceRevision)throw fail(409,'تغيّر اختيار التكلفة أو مرجع الشيت؛ حدّث البيانات وراجع اختيارك قبل الحفظ');
  let manualCost=Object.hasOwn(body,'manualCost')?body.manualCost:c.selection.manualCost;
  if(manualCost===''||manualCost==null)manualCost=null;
  else{if(typeof manualCost!=='string'&&typeof manualCost!=='number'||!/^\d+(?:\.\d{1,6})?$/.test(String(manualCost))||!Number.isFinite(Number(manualCost))||Number(manualCost)>1e9)throw fail(400,'أدخل تكلفة يدوية صحيحة بالجنيه، صفر أو أكبر وبحد أقصى 6 منازل عشرية');manualCost=Number(manualCost);}
  if(body.mode==='manual'&&manualCost===null)throw fail(400,'أدخل التكلفة اليدوية؛ الحقل الفارغ لا يعني صفرًا');
  const country=body.mode==='country'?String(body.country||''):'';
  if(body.mode==='country'&&!c.countries.some(p=>p.country===country&&p.selectable))throw fail(400,'البلد المختار لا يحتوي على تكلفة واحدة مؤكدة؛ راجع المرجع أو اختر تكلفة يدوية');
  const manualNote=String(body.manualNote??c.selection.manualNote).trim();if(manualNote.length>500)throw fail(400,'ملاحظة التكلفة يجب ألا تتجاوز 500 حرف');
  const next={mode:body.mode,country,manualCost,manualNote,version:c.selection.version+1};
  // Preserve previously known acquisition costs before changing the reference.
  await store.freezeOrderCosts({accounts:[c.account.name],asin:c.asin});
  await db.query(`INSERT INTO product_cost_policies(workspace_id,account_id,asin,mode,country,manual_cost,manual_note,version,updated_by)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(account_id,asin) DO UPDATE SET mode=excluded.mode,country=excluded.country,manual_cost=excluded.manual_cost,manual_note=excluded.manual_note,version=excluded.version,updated_by=excluded.updated_by,updated_at=now()`,[req.scope.workspace.id,c.account.id,c.asin,next.mode,next.country,next.manualCost,next.manualNote,next.version,req.user.id]);
  const effective=createCostReference(c.products,[],[{asin:c.asin,...next}])('',c.asin);
  await db.query('INSERT INTO product_cost_policy_history(workspace_id,account_id,asin,before_state,after_state,changed_by) VALUES($1,$2,$3,$4,$5,$6)',[req.scope.workspace.id,c.account.id,c.asin,JSON.stringify(c.selection),JSON.stringify({...next,effectiveCost:effective.costKnown?effective.cost:null,basis:effective.costBasis}),req.user.id]);
 });}finally{store.invalidate();}
 return read(req);
}
module.exports={read,save};
