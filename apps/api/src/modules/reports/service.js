const {isSale,needsReview}=require('@axel/domain/src/order-sales');
const logic=require('@axel/domain');
const store=require('../../repositories/data.repository');
const {fail}=require('../../services/http');
// Nothing before DATA_FROM is shown in any report or list (the data itself is kept).
const DATA_FROM=/^\d{4}-\d{2}-\d{2}$/.test(process.env.DATA_FROM||'')?process.env.DATA_FROM:'2026-01-01';
function dates(query){
 const today=new Date().toISOString().slice(0,10);let from=query.get('from')||today.slice(0,8)+'01',to=query.get('to')||today;
 if(from<DATA_FROM)from=DATA_FROM;if(to<DATA_FROM)throw fail(400,'البيانات المعروضة تبدأ من '+DATA_FROM);
 const valid=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
 if(!valid(from)||!valid(to)||from>to)throw fail(400,'اختر فترة زمنية صحيحة');return {from,to};
}
async function report(scope,kind,from,to){
 // Orders held for a matching review make only the period they were bought in incomplete.
 const apiReviews=(await require('../../database/client').query("SELECT account_id,count(*) AS n FROM amazon_order_snapshots WHERE error IS NOT NULL AND account_id=ANY($1::uuid[]) AND (payload->0->>'purchase-date' IS NULL OR ((payload->0->>'purchase-date')::timestamptz AT TIME ZONE 'Africa/Cairo')::date BETWEEN $2::date AND $3::date) GROUP BY account_id",[scope.accounts.map(a=>a.id),from,to])).rows;
 const original=await store.derived(scope.names),all=kind==='forecast'?require('@axel/domain/src/sales-forecast').forecastData(original):original;
 const calculate=kind==='goods'?logic.goods:logic.dashboard;
 const combined=calculate(all,from,to);
 const accountRows=[];
 for(const account of scope.accounts){const view=scope.accounts.length===1?all:Object.fromEntries(Object.entries(all).map(([key,rows])=>[key,rows.filter(row=>row.account===account.name)]));const values=calculate(view,from,to);const fees=await store.financialCoverage(account.name,from,to);accountRows.push({account,values,fees});}
 const rows=combined.map(row=>({metric:row.metric,total:row.total,byAccount:accountRows.map(a=>({id:a.account.id,name:a.account.name,value:a.values.find(v=>v.metric===row.metric)?.total??null}))}));
 if(['profit','forecast'].includes(kind)){
  const profit=rows.find(r=>r.metric==='Net Profit');
  for(const cell of profit.byAccount)if((!accountRows.find(a=>a.account.id===cell.id).fees.complete||apiReviews.some(a=>a.account_id===cell.id)))cell.value=null;
  if(apiReviews.length||accountRows.some(a=>!a.fees.complete))profit.total=null;
 }
 let projection=null;
 if(kind==='forecast'){
  const {contributions,plans}=require('./breakdown'),parts=contributions(all,plans['Net Profit'],from,to);
  projection={stages:require('@axel/domain/src/sales-forecast').stages(all,from,to),knownSubtotal:parts.reduce((n,r)=>n+(r.contribution??0),0),missingContributions:parts.filter(r=>r.contribution===null).length};
 }
 return {forecast:kind==='forecast',projection,forecastNotice:kind==='forecast'?require('@axel/domain/src/sales-forecast').notice:null,directOrderIssues:apiReviews.reduce((n,a)=>n+Number(a.n),0),from,to,accounts:scope.accounts,rows,salesRecognitionIssues:all.orders.filter(o=>needsReview(o)&&o.date>=from&&o.date<=to).length,lifecycleIssues:['profit','forecast'].includes(kind)?require('@axel/domain/src/lifecycle').financialIssues(all,from,to):[],fees:accountRows.map(a=>({accountId:a.account.id,account:a.account.name,...a.fees})),missingSales:all.orders.filter(o=>isSale(o)&&o.salesKnown===false&&o.date>=from&&o.date<=to).length,missingCosts:all.orders.filter(o=>isSale(o)&&!o.productFound&&o.date>=from&&o.date<=to).length};
}
module.exports={DATA_FROM,dates,report};
