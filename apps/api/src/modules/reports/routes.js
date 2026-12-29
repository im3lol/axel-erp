const {isSale,needsReview}=require('@axel/domain/src/order-sales');
const store=require('../../repositories/data.repository');
const logic=require('@axel/domain');
const {finance,fail,boundedNumber}=require('../../services/http');
const {dates,report}=require('./service');
const {load}=require('./datasets');
// Lists follow the period chosen at the top of the page (pfrom/pto): rows dated outside it are left out of the
// table, counts, shortcuts, options and export. One filtered object per data revision and period keeps answers cached.
const periodViews=new WeakMap();
function inPeriod(data,req){
 if(!req.query.get('pfrom')||!data.cols?.some(col=>col.k==='date'))return data;
 const {from,to}=dates(new URLSearchParams({from:req.query.get('pfrom'),to:req.query.get('pto')||''}));
 let byPeriod=periodViews.get(data);if(!byPeriod){byPeriod=new Map();periodViews.set(data,byPeriod);}
 const key=from+'|'+to;
 if(!byPeriod.has(key))byPeriod.set(key,{...data,period:{from,to},rows:data.rows.filter(row=>{const day=String(row.date||'').slice(0,10);return day>=from&&day<=to;})});
 return byPeriod.get(key);
}
const viewData=async req=>inPeriod(await require('../notifications/target').restrict(await load(req),req),req);
const filtering=require('./filtering');
const {analytics}=require('./analytics');
const presets=require('./presets');
const {periodSummary,expenseBreakdown}=require('./period');
// View answers per data object (a new data object per data revision, so stale answers are never served).
const responses=new WeakMap();
module.exports={
 'GET /api/views/:name/options':async req=>{
  const data=await viewData(req),col=data.cols.find(c=>c.k===req.query.get('field'));if(!col)throw fail(400,'عمود القيم غير صالح');
  const plan=filtering.parse(req.query,data.cols);
  return filtering.options(filtering.facetRows(data.rows,plan,col.k),col,String(req.query.get('optionQ')||'').slice(0,500),200);
 },
 'GET /api/views/:name':async req=>{
  const data=await viewData(req);
  // Same data object + same query = same answer: reuse it (paging back, refreshing, re-opening a list).
  let memo=responses.get(data);if(!memo){memo=new Map();responses.set(data,memo);}
  const memoKey=[...req.query].filter(([k])=>!['_','workspace','account'].includes(k)).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('&');
  const sources=await require('../../services/source-freshness').read(req.scope,data.sourceViews||data.name);
  if(memo.has(memoKey))return {...memo.get(memoKey),sources};
  // The filtered and sorted set, facets and shortcut counts do not depend on the page: compute them once per
  // search/filter/sort and slice pages from it, so paging and page-size changes are instant.
  const baseKey='base|'+[...req.query].filter(([k])=>!['_','workspace','account','page','pageSize','meta','charts','bucket'].includes(k)).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('&');
  let base=memo.get(baseKey);
  if(!base){
   const plan=filtering.parse(req.query,data.cols);
   // Normalize/search the record set once; facets and shortcut counts reuse it.
   const searched=plan.words.length?filtering.apply(data.rows,{...plan,rules:[]}):data.rows,rulePlan={...plan,words:[]};
   const matched=filtering.apply(searched,rulePlan);
   // A shortcut whose columns this list does not have would reject the whole request; leave it out instead.
   const available=new Set(filtering.fields(data.cols).map(col=>col.k));
   const quick=presets(data).filter(p=>p.filters.rules.every(rule=>available.has(rule.field))),currentFilters=req.query.get('filters')?JSON.parse(req.query.get('filters')):{match:'all',rules:[]};
   base={plan,matched,rows:filtering.sort(matched,plan),quick,
    filterFacets:Object.fromEntries(filtering.fields(data.cols).filter(c=>c.kind==='enum').map(col=>[col.k,filtering.options(filtering.facetRows(searched,rulePlan,col.k),col,'',100)])),
    presetCounts:quick.map(p=>{const combined=require('./preset-composition').compose(currentFilters,p.filters);if(combined.rules.length>20||plan.match==='any'&&plan.rules.length)return null;return filtering.apply(searched,filtering.parse(new URLSearchParams({filters:JSON.stringify(combined)}),data.cols)).length;}),
    analytics:new Map()};
   memo.set(baseKey,base);
  }
  const {matched,rows}=base;
  const pageSize=boundedNumber(req.query.get('pageSize'),50,10,200),requested=boundedNumber(req.query.get('page'),1,1,100000),page=Math.min(requested,Math.max(1,Math.ceil(rows.length/pageSize)));
  const bucket=req.query.get('bucket')||null;if(bucket&&!['day','week','month'].includes(bucket))throw fail(400,'تجميع الرسم غير صالح');
  const response={name:data.name,cols:data.cols,rows:rows.slice((page-1)*pageSize,page*pageSize).map(row=>Object.fromEntries([['id',row.id],...(['orders','sales'].includes(data.name)?[['salesTreatmentLabel',row.salesTreatmentLabel],['removalRecordIds',row.removalRecordIds]]:[]),...data.cols.map(col=>[col.k,row[col.k]])])),total:rows.length,baseTotal:data.rows.length,page,pageSize,period:data.period||null,notification:data.notification||null,summary:data.summary||null};
  if(data.name==='inventory'){
   const units=key=>matched.reduce((s,r)=>s+(r[key]||0),0),incomplete=matched.some(r=>r.stock>0&&r.costStatus==='ناقصة');
   // Known-cost value; rows without a cost are reported in missingCost instead of hiding every total.
   const value=key=>Math.round(matched.filter(r=>r.costStatus!=='ناقصة').reduce((s,r)=>s+(r[key]||0),0)*100)/100;
   response.inventorySummary={valueComplete:!incomplete,records:matched.length,stock:units('stock'),available:units('amzAvailable'),reserved:units('amzReserved'),unsellable:units('amzUnfulfillable'),researching:units('amzResearching'),inbound:units('amzInbound'),missingCost:matched.filter(r=>r.stock>0&&r.costStatus==='ناقصة').length,
    stockValue:value('stockValue'),availableValue:value('availableValue'),unsellableValue:value('unsellableValue'),reservedValue:value('reservedValue'),researchingValue:value('researchingValue'),inboundValue:value('inboundValue'),
    unsellableBreakdown:Object.fromEntries([['Customer Damaged','amzCustomerDamaged'],['Warehouse Damaged','amzWarehouseDamaged'],['Distributor Damaged','amzDistributorDamaged'],['Carrier Damaged','amzCarrierDamaged'],['Defective','amzDefective'],['Expired','amzExpired']].map(([label,key])=>[label,units(key)]))};
  }
  if(data.name==='amazon-payments'){
   const r2=x=>Math.round((x+Number.EPSILON)*100)/100,keys=['productSales','shippingCredits','promotionalRebates','sellingFees','fbaFees','otherTransactionFees','other','total'];
   response.summary={paymentTotals:true,expenses:expenseBreakdown(matched.filter(r=>r._fees).map(r=>({fees:r._fees,orderId:r.orderId,type:r.type,category:r._category,amount:r._cost}))),lines:matched.length,orders:new Set(matched.filter(r=>r.orderId).map(r=>r.account+'|'+r.orderId)).size,totals:Object.fromEntries(keys.map(k=>[k,r2(matched.reduce((n,r)=>n+(Number(r[k])||0),0))]))};
  }
  if(data.name==='expenses'){
   // The same totals as the overview's expenses card, for the matched lines: one figure per fee column.
   const r2=x=>Math.round((x+Number.EPSILON)*100)/100,keys=['sellingFees','fbaFees','otherTransactionFees','other'];
   const totals=Object.fromEntries(keys.map(k=>[k,r2(matched.reduce((n,r)=>n+(Number(r[k])||0),0))]));
   // Exactly what the overview's expenses card shows for the same dates (same lines, same breakdown).
   const breakdown=expenseBreakdown(matched.filter(r=>r._fees).map(r=>({fees:r._fees,orderId:r.orderId,type:r.type,category:r._category,amount:r._cost})));
   response.summary={expenseTotals:true,lines:matched.length,net:r2(matched.reduce((n,r)=>n+(Number(r.amount)||0),0)),totals,...breakdown};
  }
  if(data.name==='refunds'){
   // Money refunded to customers in the matched rows; lines whose order is outside the imported data are listed but
   // not counted (their sale was never counted either), the same rule as the profit report.
   const counted=matched.filter(r=>r.counted!==false),r2=x=>Math.round((x+Number.EPSILON)*100)/100;
   response.refundSummary={records:matched.length,counted:counted.length,amount:r2(counted.reduce((n,r)=>n+(Number(r.amount)||0),0)),units:counted.reduce((n,r)=>n+(Number(r.qty)||0),0),orders:new Set(counted.map(r=>r.account+'|'+r.orderId)).size,notCounted:matched.length-counted.length};
  }
  response.filterFacets=base.filterFacets;response.presetCounts=base.presetCounts;
  if(req.query.get('meta')!=='0')response.filterMeta={columns:filtering.schema(data),presets:base.quick};
  if(req.query.get('charts')!=='0'){const k=bucket||'auto';if(!base.analytics.has(k))base.analytics.set(k,analytics(data,matched,bucket));response.analytics=base.analytics.get(k);}
  memo.set(memoKey,response);
  // Bounded memory per data object: drop the oldest answers and bases first.
  while(memo.size>60)memo.delete(memo.keys().next().value);
  return {...response,sources};
 },
 'GET /api/views/:name/export':async req=>{
  const data=await viewData(req),plan=filtering.parse(req.query,data.cols),rows=filtering.sort(filtering.apply(data.rows,plan),plan);
  const escape=(value,col)=>{const n=['n','m'].includes(col?.t)?filtering.numeric(value):null;if(n!==null)value=n;let text=String(value??'');if(typeof value==='string'&&/^[=+@\t\r-]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
  return {download:{type:'text/csv; charset=utf-8',filename:data.name+'-'+(req.scope.account?.name||req.scope.workspace.slug)+'.csv',text:'\uFEFF'+[data.cols.map(c=>escape(c.label)).join(','),...rows.map(r=>data.cols.map(c=>escape(r[c.k],c)).join(','))].join('\r\n')}};
 },
 'GET /api/business-report':async req=>{finance(req);const{from,to}=dates(req.query);const data=await require('./business').businessReport(req.scope,from,to);data.sources=await require('../../services/source-freshness').read(req.scope,'business-report');return data;},
 'GET /api/dashboard':async req=>{finance(req);const{from,to}=dates(req.query);return report(req.scope,'profit',from,to);},
 'GET /api/goods':async req=>{const{from,to}=dates(req.query);return report(req.scope,'goods',from,to);},
 // Net sales per month for the overview chart: Cairo's today, one calculation per data revision and day.
 'GET /api/monthly':async req=>{
  finance(req);const d=await store.derived(req.scope.names),today=new Date().toLocaleDateString('en-CA',{timeZone:'Africa/Cairo'});
  let memo=monthlies.get(d);if(!memo||memo.today!==today){memo={today,value:logic.monthly(d,'total',today)};monthlies.set(d,memo);}
  const first=require('./service').DATA_FROM.slice(0,7),m=memo.value;
  return {...m,months:m.months.filter(x=>x.month>=first),today,accounts:req.scope.accounts.map(a=>a.name)};
 },
 'GET /api/overview':async req=>{
  const{from,to}=dates(req.query),d=await store.derived(req.scope.names);
  // One answer per data revision, period and permission level.
  let memo=overviews.get(d);if(!memo){memo=new Map();overviews.set(d,memo);}
  const memoKey=from+'|'+to+'|'+(req.user.canDashboard?1:0);
  if(!memo.has(memoKey)){const pending=buildOverview(req,d,from,to);memo.set(memoKey,pending);pending.catch(()=>memo.delete(memoKey));}
  return memo.get(memoKey);
 },
};
const overviews=new WeakMap(),monthlies=new WeakMap();
// Value at cost of the stock whose cost is known; stock without a cost is counted separately (stockMissingCost).
const knownStockValue=inventory=>Math.round(inventory.filter(i=>!i.duplicate&&i.costKnown!==false).reduce((n,i)=>n+(i.stock||0)*(Number(i.cost)||0),0)*100)/100;
async function buildOverview(req,d,from,to){
 {
  const goods=logic.goods(d,from,to);
  const metric=name=>goods.find(r=>r.metric===name)?.total??0;
  const data={from,to,accounts:req.scope.accounts,metrics:{unitsSold:metric('Units Sold'),stock:metric('Stock Now'),shipments:metric('Units Sent to Amazon'),inbound:metric('Units on the Way to Amazon'),returns:metric('Units Returned'),stockValue:knownStockValue(d.inventory)},stockMissingCost:d.inventory.filter(i=>!i.duplicate&&i.stock>0&&i.costKnown===false).length,lowStock:d.inventory.filter(i=>i.stock<=1&&i.asin).length,openClaims:d.returns.filter(r=>r.claim&&r.claimStatus!=='Reimbursed').length,stockStates:require('./business').stock(d.inventory),claims:require('@axel/domain/src/claims').claimsSummary(d),missingCosts:d.orders.filter(o=>isSale(o)&&!o.productFound&&o.date>=from&&o.date<=to).length};
  if(req.user.canDashboard){const profit=await report(req.scope,'profit',from,to);data.profitLines=require('./pnl').pnlLines(profit,[]);for(const [key,name] of [['sales','Gross Sales'],['netSales','Net Sales'],['profit','Net Profit']])data.metrics[key]=profit.rows.find(r=>r.metric===name)?.total??null;data.fees=profit.fees;data.missingSales=profit.missingSales;
   const breakdown=require('./breakdown'),parts=breakdown.contributions(d,breakdown.plans['Net Profit'],from,to);
   data.financial={knownContribution:parts.reduce((n,r)=>n+(r.contribution??0),0),missingContributions:parts.filter(r=>r.contribution===null).length,lifecycleIssues:profit.lifecycleIssues.length,reasons:[...new Set(profit.lifecycleIssues.map(r=>r.reason))]};}
  data.period=periodSummary(d,from,to,req.user.canDashboard);if(data.period&&data.profitLines)data.period.profitLines=data.profitLines;
  return data;
 }
}
