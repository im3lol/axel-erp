const {labels}=require('./metrics');
// [dashboard metric, sign, extra]. sign -1 shows a cost as a negative amount.
const LINES=[
 ['Gross Sales',1,{page:'orders'}],
 ['Return Sales Deduction',-1,{page:'refunds'}],
 ['Reimbursement Sales',1,{page:'reimbursements'}],
 ['Net Sales',1,{strong:true}],
 ['Orders Product Cost',-1,{page:'orders',sub:true}],
 ['Reimbursement Product Cost',-1,{page:'reimbursements',sub:true}],
 ['Sellable Returned Cost',1,{page:'returns',sub:true}],
 ['Loss Returned Cost',1,{page:'losses',sub:true}],
 ['Net Product Cost',-1,{strong:true}],
 ['Gross Profit Before Expenses',1,{strong:true}],
 ['Amazon Fees',-1,{page:'expenses'}],
 ['Ads',-1,{page:'expenses'}],
 ['Storage Fees',-1,{page:'expenses'}],
 ['Subscription',-1,{page:'expenses'}],
 ['Losses',-1,{page:'losses'}],
 ['Disposal Losses',-1,{page:'removals'}],
 ['Manual Expenses',-1,{page:'expenses'}],
 ['Total Expenses',-1,{strong:true}],
 ['Net Profit',1,{strong:true}],
];

function pnlLines(profit,accounts){
 const r2 = x => Math.round((x+Number.EPSILON)*100)/100;
 const signed = (v,sign) => v===null||v===undefined ? null : (r2(v*sign)||0);
 const lines = [];
 for(const [metric,sign,extra] of LINES){
  const row = profit.rows.find(r=>r.metric===metric);
  if(!row) continue;
  const byAccount = accounts.length>1
    ? accounts.map(a=>{
        const accValObj = (row.byAccount.find(x=>x.id===a.id)||{});
        const val = accValObj.value ?? null;
        return {id:a.id,name:a.name,value:signed(val,sign)};
      })
    : [];
  lines.push({
   metric,
   label: labels[metric]||metric,
   total: signed(row.total,sign),
   byAccount,
   ...extra
  });
 }
 return lines;
}

module.exports={pnlLines,LINES};
