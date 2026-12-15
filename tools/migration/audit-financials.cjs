// Read-only audit: run in the API runtime. Output contains aggregate business figures.
const db=require('../../apps/api/src/database/client');
const store=require('../../apps/api/src/repositories/data.repository');
const logic=require('@axel/domain');
const {contributions,plans}=require('../../apps/api/src/modules/reports/breakdown');
async function main(){
 const today=new Date().toISOString().slice(0,10),current=today.slice(0,8)+'01',previousEnd=new Date(Date.parse(current+'T00:00:00Z')-86400000).toISOString().slice(0,10),previous=previousEnd.slice(0,8)+'01';
 const accounts=(await db.query('SELECT id,name,workspace_id FROM amazon_accounts ORDER BY name')).rows;
 const result={at:new Date().toISOString(),checks:0,mismatches:[],accounts:[]};
 for(const account of accounts){
  const d=await store.derived([account.name]),first=d.orders.map(o=>o.date).filter(Boolean).sort()[0]||current;
  const entry={account:account.name,missingStockCosts:d.inventory.filter(r=>r.stock>0&&!r.costKnown).length,periods:[]};
  for(const [name,from,to]of [['current',current,today],['previous',previous,previousEnd],['history',first,today]]){
   const fees=await store.financialCoverage(account.name,from,to),reports={profit:logic.dashboard(d,from,to),goods:logic.goods(d,from,to)};
   for(const [kind,metrics]of Object.entries(reports))for(const metric of metrics){
    const parts=contributions(d,plans[metric.metric],from,to),missing=parts.filter(p=>p.contribution===null).length,known=parts.reduce((n,p)=>n+(p.contribution??0),0);result.checks++;
    if(metric.total!==null&&(missing||Math.abs(metric.total-known)>.01))result.mismatches.push({account:account.name,period:name,kind,metric:metric.metric,missing,difference:metric.total-known});
   }
   const active=d.orders.filter(r=>!r.cancelled&&r.date>=from&&r.date<=to);
   entry.periods.push({name,from,to,missingOrderCosts:active.filter(r=>!r.productFound).length,missingSales:active.filter(r=>r.salesKnown===false).length,fees,metrics:reports.profit.filter(r=>['Gross Sales','Orders Product Cost','Net Profit'].includes(r.metric)).map(r=>({metric:r.metric,value:r.metric==='Net Profit'&&!fees.complete?null:r.total}))});
  }
  result.accounts.push(entry);
 }
 console.log(JSON.stringify(result));if(result.mismatches.length)process.exitCode=1;
}
main().catch(e=>{console.error(e.code||e.name);process.exitCode=1;}).finally(()=>db.close());
