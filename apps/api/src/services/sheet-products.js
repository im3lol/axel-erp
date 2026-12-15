const db=require('../database/client');
const store=require('../repositories/data.repository');
const config=require('../config');
const model=require('@axel/domain/src/sheet-products');
async function applySnapshot(workspaceId,snapshot){
 const parsed=model.parse(snapshot.values,snapshot);
 const accounts=(await db.query('SELECT id,name FROM amazon_accounts WHERE workspace_id=$1',[workspaceId])).rows;
 const byName=new Map(accounts.map(a=>[a.name.toLowerCase(),a.name]));
 const candidates=(await db.query("SELECT data->>'sku' sku,data->>'fnsku' fnsku,data->>'asin' asin,data->>'account' account FROM rows WHERE workspace_id=$1 AND kind IN ('product','fbastock','listing')",[workspaceId])).rows;
 const indexes=Object.fromEntries(['sku','fnsku','asin'].map(key=>[key,new Map()]));
 for(const row of candidates)for(const key of ['sku','fnsku','asin']){const value=String(row[key]||'').trim();if(!value||!byName.has(String(row.account||'').toLowerCase()))continue;if(!indexes[key].has(value))indexes[key].set(value,new Set());indexes[key].get(value).add(byName.get(row.account.toLowerCase()));}
 let resolved=0;const unresolved=[];
 for(const p of parsed){p.sheetAccount=p.account;const known=byName.get(p.account.toLowerCase());if(known){p.account=known;continue;}
  let found=null;for(const key of ['sku','fnsku','asin']){const match=indexes[key].get(p[key]);if(match?.size===1){found=[...match][0];break;}if(match?.size>1)break;}
  if(found){p.account=found;resolved++;}else unresolved.push(p.sourceRow);
 }
 if(unresolved.length)throw Error('تعذّر تحديد حساب Amazon لـ '+unresolved.length+' صف في الشيت (مثل الصف '+unresolved.slice(0,5).join('، ')+'). راجع Acount؛ لم يتم تعديل المنتجات.');
 const current=(await db.query("SELECT count(*) n FROM rows WHERE kind='product' AND workspace_id=$1",[workspaceId])).rows[0].n;
 if(!parsed.length||parsed.length<current*.8)throw Error('عدد منتجات الشيت أقل من المتوقع؛ لم يتم استبدال البيانات');
 // Count only conflicts still open: an ASIN whose country or manual cost was already chosen is settled.
 const policies=(await db.query('SELECT p.asin,p.mode,p.country,p.manual_cost::float8 AS "manualCost",a.name account FROM product_cost_policies p JOIN amazon_accounts a ON a.id=p.account_id AND a.workspace_id=p.workspace_id WHERE p.workspace_id=$1',[workspaceId])).rows;
 const resolvers=new Map(),settled=new Map();for(const account of new Set(parsed.map(p=>p.account))){const own=parsed.filter(p=>p.account===account),reference=require('@axel/domain/src/cost-reference');resolvers.set(account,reference.createCostReference(own));settled.set(account,reference.createCostReference(own,[],policies.filter(r=>r.account===account)));}
 const seen=new Set(),conflicts=new Set();let duplicates=0;for(const p of parsed){const key=p.account+'::'+p.asin,resolution=resolvers.get(p.account)(p.sku,p.asin,p.fnsku);p.costUsage=resolution.costKnown?'معتمد حسب ASIN':resolution.costReason;if(p.asin&&seen.has(key))duplicates++;if(p.asin)seen.add(key);if(resolution.costReason==='تكاليف مختلفة لنفس ASIN'&&settled.get(p.account)(p.sku,p.asin,p.fnsku).costReason==='تكاليف مختلفة لنفس ASIN')conflicts.add(key);}
 const at=snapshot.at||new Date().toISOString();
 // The order costs with the new sheet are calculated first, outside the write transaction (see orderCostCandidates):
 // the transaction below only writes, so the sync workers never wait for the calculation.
 const costs=await store.orderCostCandidates(workspaceId,parsed);
 const meta={sheetId:snapshot.sheetId,tab:snapshot.tab,gid:snapshot.gid??null,at,rows:parsed.length,resolved,unresolved:0,missingCosts:parsed.filter(p=>!p.costKnown).length,duplicates,conflictingAsins:conflicts.size,mode:snapshot.mode||'service-account',basis:'Office Price (P), EGP, matched by ASIN within seller; conflicting current costs unresolved; frozen order costs retained',...(snapshot.sheetId===model.KNOWN_SHEET?{origins:model.origins}:{})};
 await db.transaction(async()=>{
  await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",['google-products:'+workspaceId]);
  await db.query("SELECT pg_advisory_xact_lock(hashtext('product-cost-reference'))");
  await store.replaceKind('product',parsed,workspaceId);
  meta.costRefresh=await store.applyOrderCosts(workspaceId,costs,{sheetId:snapshot.sheetId,tab:snapshot.tab,at,trigger:'Google Sheets refresh'});
  meta.basis='Current selected ASIN cost refreshed from Office Price (P), EGP; manual/country selections preserved; prior values audited';
  await store.setNote('product-source',workspaceId,JSON.stringify(meta));
  await store.notify('','products','تم تحديث تكلفة الشيت: '+meta.costRefresh.changedOrders+' بند طلب و'+meta.costRefresh.changedReimbursements+' تعويض تغيّرت تكلفتهم',{count:parsed.length,resolved,missingCosts:meta.missingCosts,duplicates,...meta.costRefresh,at,timeZone:'Africa/Cairo'},workspaceId);
 });
 await store.refreshSummaries();return meta;
}
module.exports={applySnapshot};
