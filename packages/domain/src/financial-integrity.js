const {saleCandidate,needsReview}=require('./order-sales');
// Completeness follows the inputs actually used by each metric, not unrelated gaps.
const metricInputs={
 'Gross Sales':['sales'],'Return Sales Deduction':['refunds'],'Reimbursement Sales':['reimbursementAmount'],
 'Net Sales':['sales','refunds','reimbursementAmount'],
 'Orders Product Cost':['orderCost'],'Reimbursement Product Cost':['reimbursementCost'],'Sellable Returned Cost':['returnedCost'],'Loss Returned Cost':['lossCost'],
 'Net Product Cost':['orderCost','reimbursementCost','returnedCost','lossCost'],
 'Gross Profit Before Expenses':['sales','refunds','reimbursementAmount','orderCost','reimbursementCost','returnedCost','lossCost'],
 'Losses':['lossCost'],'Disposal Losses':['disposalCost'],'Total Expenses':['lossCost','disposalCost'],
 // Return loss is reclassified out of product cost into expenses and cancels in net profit; disposal loss does not.
 'Net Profit':['sales','refunds','reimbursementAmount','orderCost','reimbursementCost','returnedCost','disposalCost','lifecycle'],
 'Net Sales After Amazon Charges':['sales','refunds','reimbursementAmount'],
 'Units Sold':['soldQuantity'],'Cost of Units Sold':['orderCost'],
 'Cost of Sellable Returns':['returnedCost'],
 'Current Stock Cost Value':['stockCost'],'Stock Cost Value':['stockCost'],
 'Shipment Sent Cost':['shipmentCost'],'Cost of Units Sent':['shipmentCost'],'Value Missing from Shipments':['shipmentLoss'],
};
function missingInputs(d,from,to,account=null){
 const belongs=r=>!account||r.account===account;
 const ranged=r=>belongs(r)&&r.date&&r.date>=from&&r.date<=to;
 const active=r=>ranged(r)&&saleCandidate(r);
 const unknownOrder=r=>!r.costFrozen&&!r.productFound;
 return {
  lifecycle:require('./lifecycle').financialIssues(d,from,to,account).length>0,
  sales:d.orders.some(r=>active(r)&&(needsReview(r)||r.salesKnown===false)),
  soldQuantity:d.orders.some(r=>active(r)&&(needsReview(r)||r.quantityKnown===false)),
  orderCost:d.orders.some(r=>active(r)&&(needsReview(r)||r.quantityKnown===false||r.qty!==0&&unknownOrder(r))),
  refunds:d.deductions.some(r=>ranged(r)&&r.amountKnown===false),
  reimbursementAmount:d.reimbursements.some(r=>ranged(r)&&r.amountKnown===false),
  reimbursementCost:d.reimbursements.some(r=>ranged(r)&&r.impact&&(r.cashQty??r.qty)!==0&&!r.costFrozen&&!r.productFound),
  returnedCost:d.returns.some(r=>ranged(r)&&r.sellable&&r.qty!==0&&r.costKnown===false),
  lossCost:d.losses.some(r=>ranged(r)&&r.qty!==0&&r.costKnown===false),
  disposalCost:(d.disposals||[]).some(r=>ranged(r)&&r.qty!==0&&r.costKnown===false),
  stockCost:d.inventory.some(r=>belongs(r)&&r.stock!==0&&r.costKnown===false),
  shipmentCost:d.shipments.some(r=>ranged(r)&&r.shipped!==0&&r.costKnown===false),
  shipmentLoss:d.shipments.some(r=>ranged(r)&&r.missing!==0&&r.costKnown===false),
 };
}
const complete=(metric,missing)=>(metricInputs[metric]||[]).every(key=>!missing[key]);
module.exports={missingInputs,complete,metricInputs};
