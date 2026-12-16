// One business report for a period: P&L, stock by Amazon state with cost, claims, shipments, orders and returns.
// Every number comes from the same calculations as the individual pages; nothing here is recalculated differently.
const store=require('../../repositories/data.repository');
const {report}=require('./service');
const {present}=require('./cost-presentation');
const {isSale}=require('@axel/domain/src/order-sales');
const {claimsSummary}=require('@axel/domain/src/claims');
const r2=x=>x===null||x===undefined?null:Math.round((x+Number.EPSILON)*100)/100;
const sum=(rows,f)=>rows.reduce((t,r)=>t+(Number(f(r))||0),0);
const STATES=[['available','متاح للبيع (Fulfillable)','amzAvailable','availableValue'],['reserved','محجوز (Reserved)','amzReserved','reservedValue'],['unsellable','تالف (Unfulfillable)','amzUnfulfillable','unsellableValue'],['researching','قيد البحث (Researching)','amzResearching','researchingValue'],['inbound','في الطريق (Inbound)','amzInbound','inboundValue'],['total','المخزون كله عند أمازون','stock','stockValue']];
function stock(inventory){
 const rows=inventory.filter(i=>!i.duplicate).map(i=>present('inventory',i)),incomplete=rows.some(r=>r.stock>0&&r.costStatus==='ناقصة');
 // Value of the SKUs with a known cost; SKUs without one are counted (missingCostSkus), never valued at zero silently.
 return {complete:!incomplete,states:STATES.map(([key,label,units,value])=>({key,label,units:sum(rows,r=>r[units]),value:r2(sum(rows.filter(r=>r.costStatus!=='ناقصة'),r=>r[value]))})),
  unsellable:[['Customer Damaged','amzCustomerDamaged'],['Warehouse Damaged','amzWarehouseDamaged'],['Distributor Damaged','amzDistributorDamaged'],['Carrier Damaged','amzCarrierDamaged'],['Defective','amzDefective'],['Expired','amzExpired']].map(([label,key])=>({label,units:sum(rows,r=>r[key])})),
  missingCostSkus:rows.filter(r=>r.stock>0&&r.costStatus==='ناقصة').length,skus:rows.filter(r=>r.stock>0).length};
}
// The P&L with the same equation and the same figures as the overview's cards (see period.js):
// sales − refunded − (cost of sold − cost back in sellable stock) − expenses (as in Amazon's payments report)
// + reimbursements + amounts in your favour. One column per account, plus the total.
async function pnlFromCards(scope,from,to,d){
 const {periodSummary}=require('./period');
 const parts=[['total',periodSummary(d,from,to,true)]];
 if(scope.accounts.length>1)for(const a of scope.accounts)parts.push([a.id,periodSummary(await store.derived([a.name]),from,to,true)]);
 const value=(p,f)=>r2(f(p)??0),rows=[];
 const line=(metric,label,f,extra={})=>rows.push({metric,label,total:value(parts[0][1],f),byAccount:scope.accounts.length>1?scope.accounts.map(a=>({id:a.id,name:a.name,value:value(parts.find(([k])=>k===a.id)[1],f)})):[],...extra});
 const pr=p=>p.profit;
 line('sales','إجمالي المبيعات (product sales)',p=>pr(p).sales,{page:'orders'});
 line('refunded','خصم الاستردادات والمرتجعات (Refund)',p=>-pr(p).refunded,{page:'refunds'});
 line('netSales','صافي المبيعات',p=>pr(p).sales-pr(p).refunded,{strong:true});
 // Units that came back sellable are back in stock: their cost comes off the cost of sold units (it is not a sale).
 line('soldCost','تكلفة منتجات الطلبات',p=>-pr(p).soldCost,{page:'orders',sub:true});
 line('backToStock','ناقص: تكلفة المرتجع الصالح (رجع المخزن)',p=>pr(p).backToStock,{page:'returns',sub:true});
 line('netSoldCost','صافي تكلفة المنتجات',p=>-(pr(p).soldCost-pr(p).backToStock),{strong:true});
 line('gross','مجمل الربح قبل المصاريف',p=>pr(p).sales-pr(p).refunded-pr(p).soldCost+pr(p).backToStock,{strong:true});
 // Expense and credit lines: the union of the lines any account has, each account's own amount (0 when it has none).
 const keys=(pick)=>[...new Map(parts.flatMap(([,p])=>pick(p).map(x=>[x.category,x.label]))).entries()];
 const amount=(p,pick,key)=>pick(p).find(x=>x.category===key)?.amount||0;
 for(const [key,label] of keys(p=>p.expenses.rows))line('expense:'+key,label,p=>-amount(p,q=>q.expenses.rows,key),{page:'expenses'});
 line('expenses','إجمالي المصاريف',p=>-p.expenses.total,{strong:true,page:'expenses'});
 line('reimbursements','مبيعات التعويضات (FBA Inventory Reimbursement)',p=>pr(p).reimbursements,{page:'reimbursements'});
 for(const [key,label] of keys(p=>p.expenses.credits))line('credit:'+key,label+' (لصالحك)',p=>amount(p,q=>q.expenses.credits,key),{page:'expenses'});
 line('net','صافي الربح',p=>pr(p).net,{strong:true});
 const costMissing=parts[0][1].profit.costMissing;
 return {rows,costMissing};
}
async function businessReport(scope,from,to){
 const profit=await report(scope,'profit',from,to),d=await store.derived(scope.names);
 const inRange=r=>r.date&&r.date>=from&&r.date<=to;
 const orders=d.orders.filter(inRange),sales=orders.filter(isSale),returns=d.returns.filter(inRange);
 const shipments=d.shipments;
 const deliveries={};for(const s of shipments){const k=s.deliveryState||'غير محدد';deliveries[k]=deliveries[k]||{state:k,lines:0,shipped:0,received:0,inTransit:0,missing:0};const x=deliveries[k];x.lines++;x.shipped+=s.shipped||0;x.received+=s.received||0;x.inTransit+=s.transit||0;x.missing+=s.missing||0;}
 const cards=await pnlFromCards(scope,from,to,d);
 const missingHref='#orders?'+new URLSearchParams({workspace:scope.workspace.id,account:scope.account?.id||'all',filters:JSON.stringify({match:'all',rules:[{field:'date',op:'between',value:from,to},{field:'costStatus',op:'eq',value:'ناقصة'},{field:'salesTreatment',op:'eq',value:'sale'}]})});
 const topProducts=[...sales.reduce((m,o)=>{const k=o.account+'|'+o.sku;const x=m.get(k)||{account:o.account,sku:o.sku,name:o.name,units:0,value:0,cost:0};x.units+=o.qty||0;x.value+=o.itemPrice||0;x.cost+=o.totalCost||0;m.set(k,x);return m;},new Map()).values()].sort((a,b)=>b.value-a.value).slice(0,10).map(x=>({...x,value:r2(x.value),cost:r2(x.cost)}));
 return {
  from,to,generatedAt:new Date().toISOString(),accounts:scope.accounts.map(a=>({id:a.id,name:a.name})),
  pnl:{rows:cards.rows,basis:'cards',complete:!cards.costMissing,warnings:cards.costMissing?[{label:'بنود مبيعات بدون تكلفة (الربح أعلى من الحقيقي لحد ما تتسجل)',count:cards.costMissing,href:missingHref}]:[],fees:profit.fees},
  orders:{orders:new Set(sales.map(o=>o.orderId)).size,units:sum(sales,o=>o.qty),value:r2(sum(sales,o=>o.itemPrice)),cancelledUnits:sum(orders.filter(o=>o.cancelled),o=>o.qty),pendingUnits:sum(orders.filter(o=>o.salesTreatment==='pending'),o=>o.qty),replacements:orders.filter(o=>o.replacementOf).length},
  returnsInPeriod:{units:sum(returns,r=>r.qty),sellable:sum(returns.filter(r=>r.sellable),r=>r.qty),unsellable:sum(returns.filter(r=>!r.sellable),r=>r.qty),rate:sum(sales,o=>o.qty)?r2(sum(returns,r=>r.qty)/sum(sales,o=>o.qty)*100):null},
  stock:stock(d.inventory),
  claims:claimsSummary(d),
  shipments:{deliveries:Object.values(deliveries),open:shipments.filter(s=>s.transit>0).length},
  topProducts,
 };
}
module.exports={businessReport,stock};
