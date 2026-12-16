// The owner's period figures, shared by the overview and the business report so both show the same numbers.
const {isSale}=require('@axel/domain/src/order-sales');
// The overview's period summary: sales, returns, reimbursements, stock and expenses, each with money, units and the
// number of products. Money is shown only to users who may see financials.
const EXPENSE_LABELS={'Selling Fees':'عمولة البيع','FBA Fees':'رسوم FBA والشحن','Expected Amazon Fees':'رسوم أمازون متوقعة (لسه ما اتسجلتش)','Ads':'الإعلانات (Service Fee)','Storage Fees':'التخزين (FBA Transaction fees)','Subscription':'اشتراك البائع (Service Fee)','Removal / Return Fee':'رسوم السحب والإرجاع','Shipping Services':'Easy Ship (Amazon Fees)','FBA Inventory Fee':'رسوم مخزون FBA (FBA Transaction fees)','Other Transaction Fees':'رسوم معاملات أخرى','Other Fees':'تسويات ومبالغ أخرى من أمازون (Adjustment)','Amazon Fees':'رسوم أمازون أخرى','Manual':'مصروفات يدوية'};
function periodSummary(d,from,to,finance){
 const inPeriod=r=>r.date&&r.date>=from&&r.date<=to,r2=x=>Math.round((x+Number.EPSILON)*100)/100;
 const total=(rows,f)=>r2(rows.reduce((n,r)=>n+(Number(f(r))||0),0)),count=(rows,f)=>new Set(rows.map(f).filter(Boolean)).size;
 const money=v=>finance?v:undefined;
 const sold=d.orders.filter(o=>isSale(o)&&inPeriod(o));
 const returns=(d.returns||[]).filter(inPeriod),sellable=returns.filter(r=>r.sellable);
 const reimbursed=(d.reimbursements||[]).filter(inPeriod);
 const stock=d.inventory.filter(i=>!i.duplicate&&i.stock>0),stockKnown=stock.filter(i=>i.costKnown!==false);
 // Expenses as Amazon's payments report has them: released lines dated when Amazon recorded them (see logic payments),
 // so the card matches Amazon's report for the same dates. Deferred lines and expected fees are not in it.
 const expenseLines=finance?amazonExpenseLines(d,from,to):[];
 const expenses=finance?{...expenseBreakdown(expenseLines),basis:'amazon',from,to}:null;
 // The owner's net profit from the cards above, for the same period:
 // sales − refunded to customers − (cost of sold units − cost of units back in sellable stock) − expenses
 // + reimbursements + amounts in your favour in Amazon's report.
 let profit=null;
 if(finance){
  const salesValue=total(sold,o=>o.itemPrice),refunded=total((d.deductions||[]).filter(inPeriod),r=>r.amount),soldCost=total(sold.filter(o=>o.productFound),o=>o.totalCost),backToStock=total(sellable,r=>r.returnedCost),reimbursementAmount=total(reimbursed,r=>r.amount);
  profit={sales:salesValue,refunded,soldCost,backToStock,expenses:expenses.total,reimbursements:reimbursementAmount,credits:expenses.creditsTotal,costMissing:sold.filter(o=>!o.productFound).length,
   net:r2(salesValue-refunded-(soldCost-backToStock)-expenses.total+reimbursementAmount+expenses.creditsTotal)};
 }
 return {
  profit,
  sales:{orders:count(sold,o=>o.account+'|'+o.orderId),units:total(sold,o=>o.qty),skus:count(sold,o=>o.account+'|'+o.sku),value:money(total(sold,o=>o.itemPrice)),cost:money(total(sold.filter(o=>o.productFound),o=>o.totalCost)),costMissing:sold.filter(o=>!o.productFound).length},
  returns:{units:total(returns,r=>r.qty),skus:count(returns,r=>r.account+'|'+r.sku),cost:money(total(returns,r=>r.returnedCost)),sellableUnits:total(sellable,r=>r.qty),unsellableUnits:total(returns.filter(r=>!r.sellable),r=>r.qty),
   refunded:money(total((d.deductions||[]).filter(inPeriod),r=>r.amount))},
  reimbursements:{records:reimbursed.length,units:total(reimbursed,r=>r.qty),skus:count(reimbursed,r=>r.account+'|'+r.sku),amount:money(total(reimbursed,r=>r.amount)),cost:money(total(reimbursed.filter(r=>r.productCost!=null),r=>r.productCost)),
   cashUnits:total(reimbursed,r=>r.cashQty),inventoryUnits:total(reimbursed,r=>r.inventoryQty)},
  stock:{units:total(stock,i=>i.stock),skus:stock.length,value:r2(stockKnown.reduce((n,i)=>n+i.stock*(Number(i.cost)||0),0)),missingCost:stock.length-stockKnown.length,inbound:total(d.inventory.filter(i=>!i.duplicate),i=>i.amzInbound)},
  expenses,
 };
}
// Released Amazon money lines whose Amazon date falls in the period, as {fees,orderId,type,category,amount}.
const amazonExpenseLines=(d,from,to)=>(d.payments||[]).filter(p=>p.fees&&p.amazonDate>=from&&p.amazonDate<=to).map(p=>({fees:p.fees,orderId:p.t['order id'],type:p.t.type,category:p.category,amount:p.cost}));
// Order and refund lines are split by fee type (commission, Pick & Pack, shipping, COD ...), never filed whole under one
// category; other lines (ads, storage, ...) go by their category. Costs are listed as expenses; amounts Amazon paid you
// (adjustments, rewards, the buyer's COD fee) apart.
function expenseBreakdown(items){
 const r2=x=>Math.round((x+Number.EPSILON)*100)/100,byLabel=new Map(),add=(key,label,amount)=>{if(!amount)return;const x=byLabel.get(key)||{category:key,label,amount:0};x.amount+=amount;byLabel.set(key,x);};
 for(const e of items){
  const f=e.fees;
  // Order and refund lines by Amazon's own columns (one figure each, as in Amazon's payments report).
  if(f&&e.orderId&&/^(order|refund)$/i.test(e.type||'')){
   add('commission','عمولة البيع (selling fees · Order و Refund)',f.commission);
   add('fba','رسوم FBA (fba fees · Order و Refund)',f.fba);
   add('orderOtherFee','other transaction fees (Order و Refund)',f.otherFee);add('orderOther','other (Order و Refund)',f.other);
  }else{
   // The agreed names (ads, subscription, storage, Easy Ship); any other line under Amazon's own type name, as in the report.
   const named=['Ads','Subscription','Storage Fees','Shipping Services'].includes(e.category),type=String(e.type||'').trim()||e.category;
   add(named?e.category:'type:'+type,named?EXPENSE_LABELS[e.category]:type,Number(e.amount)||0);
  }
 }
 const lines=[...byLabel.values()].map(x=>({...x,amount:r2(x.amount)})).filter(x=>Math.abs(x.amount)>=0.01);
 const rows=lines.filter(x=>x.amount>0).sort((a,b)=>b.amount-a.amount),credits=lines.filter(x=>x.amount<0).map(x=>({...x,amount:-x.amount})).sort((a,b)=>b.amount-a.amount);
 return {total:r2(rows.reduce((n,x)=>n+x.amount,0)),rows,credits,creditsTotal:r2(credits.reduce((n,x)=>n+x.amount,0))};
}
module.exports={periodSummary,expenseBreakdown,amazonExpenseLines,EXPENSE_LABELS};
