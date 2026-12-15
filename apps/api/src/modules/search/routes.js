// One search box for the whole system: order ids, SKUs, ASINs, FNSKUs, product names, shipment and
// reimbursement numbers, inside the current workspace/account scope. Links open the matching page.
const store=require('../../repositories/data.repository');
const {fail}=require('../../services/http');
const digits=v=>String(v??'').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632));
const norm=v=>digits(v).normalize('NFKC').replace(/[ً-ٰٟـ]/g,'').trim().toLowerCase();
const LIMIT=6;
// Exact match first, then prefix, then anywhere; ties keep the newest record first.
// Normalized field values are prepared once per data revision, so every keystroke only compares strings.
const prepared=new WeakMap();
function index(rows,fields){
 let byRows=prepared.get(rows);if(!byRows){byRows=new Map();prepared.set(rows,byRows);}
 const k=fields.join('|');if(!byRows.has(k))byRows.set(k,rows.map(row=>fields.map(f=>norm(row[f]))));
 return byRows.get(k);
}
const scoreNorm=(v,q)=>!v?0:v===q?3:v.startsWith(q)?2:v.includes(q)?1:0;
function best(rows,fields,q,key){
 const found=new Map(),values=index(rows,fields);
 for(let i=0;i<rows.length;i++){
  const row=rows[i];let s=0;for(const v of values[i])s=Math.max(s,scoreNorm(v,q));if(!s)continue;
  const k=key(row),prev=found.get(k);
  if(!prev||s>prev.s||(s===prev.s&&String(row.date||'')>String(prev.row.date||'')))found.set(k,{s,row});
 }
 return [...found.values()].sort((a,b)=>b.s-a.s||String(b.row.date||'').localeCompare(String(a.row.date||''))).slice(0,LIMIT).map(x=>x.row);
}
module.exports={
 'GET /api/search':async req=>{
  const q=norm(req.query.get('q'));if(q.length<2)return {q,groups:[]};if(q.length>100)throw fail(400,'كلمة البحث أطول من المسموح');
  const d=await store.derived(req.scope.names),ws=req.scope.workspace.id,accountId=name=>req.scope.accounts.find(a=>a.name===name)?.id||'all';
  const link=(page,params)=>'#'+page+'?'+new URLSearchParams({workspace:ws,...params});
  const filtered=(page,account,rules)=>link(page,{account:accountId(account),filters:JSON.stringify({match:'all',rules})});
  const groups=[];
  const orders=best(d.orders,['orderId','merchantOrderId','sku','asin'],q,r=>r.account+'|'+r.orderId);
  if(orders.length)groups.push({key:'orders',label:'الطلبات',items:orders.map(o=>({title:o.orderId,subtitle:[o.account,o.date,o.sku,o.status].filter(Boolean).join(' · '),detail:o.name||'',href:link('order',{orderId:o.orderId,account:accountId(o.account)})}))});
  const products=best(d.inventory,['sku','asin','fnsku','name'],q,r=>r.account+'|'+r.sku);
  if(products.length)groups.push({key:'products',label:'المنتجات',items:products.map(p=>({title:p.sku,subtitle:[p.account,p.asin,'مخزون '+(p.stock??0)].filter(Boolean).join(' · '),detail:p.name||'',href:link('product',{sku:p.sku,account:accountId(p.account)})}))});
  const shipments=best(d.shipments,['po','sku'],q,r=>r.account+'|'+r.po);
  if(shipments.length)groups.push({key:'shipments',label:'الشحنات',items:shipments.map(s=>({title:s.po||s.sku,subtitle:[s.account,s.date,s.deliveryState].filter(Boolean).join(' · '),detail:'',href:filtered('shipments',s.account,[{field:'po',op:'eq',value:s.po}])}))});
  const returns=best(d.returns,['orderId'],q,r=>r.account+'|'+r.orderId+'|'+r.sku);
  if(returns.length)groups.push({key:'returns',label:'المرتجعات',items:returns.map(r=>({title:r.orderId,subtitle:[r.account,r.date,r.sku,r.disposition].filter(Boolean).join(' · '),detail:r.name||'',href:filtered('returns',r.account,[{field:'orderId',op:'eq',value:r.orderId}])}))});
  const reimbursements=best(d.reimbursements,['reimbursementId','caseId'],q,r=>r.account+'|'+r.reimbursementId);
  if(reimbursements.length)groups.push({key:'reimbursements',label:'التعويضات',items:reimbursements.map(r=>({title:r.reimbursementId,subtitle:[r.account,r.date,r.reason,r.amount].filter(v=>v!==''&&v!=null).join(' · '),detail:r.name||'',href:filtered('reimbursements',r.account,[{field:'reimbursementId',op:'eq',value:r.reimbursementId}])}))});
  return {q,groups};
 },
};
