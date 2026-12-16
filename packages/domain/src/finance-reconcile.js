 // Finances API lines arrive first; Amazon's settlement is final. Once a settlement is imported, every Order/Refund
 // line the Finances API gave for it is compared with the settlement line of the same account + type + order + SKU.
const N=v=>Number(v)||0,r2=x=>Math.round((x+Number.EPSILON)*100)/100;
const COLUMNS=['product sales','shipping credits','promotional rebates','selling fees','fba fees','other transaction fees','other','total'];
const key=t=>[t.account,String(t.type||'').toLowerCase(),t['order id']||'',t.sku||''].join('|');
function sums(rows){
 const m=new Map();
 for(const t of rows){
  if(!/^(order|refund)$/i.test(String(t.type||''))||!t['order id'])continue;
  const k=key(t),x=m.get(k)||{account:t.account,type:t.type,orderId:t['order id'],sku:t.sku||''};
  for(const c of COLUMNS)x[c]=(x[c]||0)+N(t[c]);
  m.set(k,x);
 }
 return m;
}
const who=x=>({account:x.account,type:x.type,orderId:x.orderId,sku:x.sku});
function reconcile(apiRows,settlementRows){
 const api=sums(apiRows),settled=sums(settlementRows);
 let identical=0,columnOnly=0;const mismatches=[],missing=[];
 for(const [k,a] of api){
  const s=settled.get(k);
  if(!s){if(Math.abs(a.total)>=0.01)missing.push({...who(a),api:r2(a.total)});continue;}
  const diff=r2(a.total-s.total);
  if(Math.abs(diff)>=0.01)mismatches.push({...who(a),api:r2(a.total),settlement:r2(s.total),diff});
  else if(COLUMNS.some(c=>Math.abs(a[c]-s[c])>=0.01))columnOnly++;
  else identical++;
 }
 return {compared:identical+columnOnly+mismatches.length,identical,columnOnly,mismatches,missing};
}
module.exports={reconcile,COLUMNS};
