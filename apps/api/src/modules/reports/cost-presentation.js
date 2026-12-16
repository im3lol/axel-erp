// Presentation only: retain domain arithmetic and frozen acquisition cost values.
function present(name,row){
 let known,fields=[];
 if(name==='orders'){known=row.costFrozen===true||row.productFound===true;fields=['unitCost','totalCost'];}
 else if(name==='inventory'||name==='reorder'){known=row.costKnown!==false;fields=['cost',...(row.stock>0?['stockValue','availableValue','unsellableValue','reservedValue','researchingValue']:[]),...(row.amzInbound>0?['inboundValue']:[])];}
 else if(name==='shipments'){known=row.costKnown!==false;fields=['unitCost','total',...(row.missing>0?['lossValue']:[])];}
 else if(name==='reimbursements'){known=row.costFrozen===true||row.productFound===true;fields=['cost','productCost','profit'];}
 else if(name==='returns'||name==='losses'){known=row.costKnown!==false;fields=['unitCost','returnedCost',...(!row.sellable&&row.qty>(row.reimbursedQty||0)?['loss']:[])];}
 else if(name==='removals'){known=row.costKnown!==false;fields=['unitCost',...(row.shipped>0?['shippedValue']:[]),...(row.disposed>0?['disposedValue']:[])];}
 else if(name==='claims'){known=row.claimCostKnown!==false;fields=['claimCost'];}
 else if(name==='refunds')return {...row,amount:row.amountKnown===false?null:row.amount};
 else return row;
 const result={...row,costStatus:known?'متاحة':'ناقصة'};
 if(name==='orders'){
  result.saleUnitPrice=row.salesKnown!==false&&row.qty>0?row.itemPrice/row.qty:null;
  result.salesStatus=row.salesKnown===false?'ناقصة':'متاحة';
  if(row.salesKnown===false)result.itemPrice=null;
  if(row.quantityKnown===false){result.qty=null;result.totalCost=null;}
 }
 if(name==='orders')result.costBasis=row.costFrozen?'تكلفة محفوظة · تُراجع مع تحديث الشيت':known?(row.costMatchBasis||'تكلفة المنتج الحالية'):'غير متاحة';
 if(name==='returns'&&row.salesKnown===false)result.salesDeduction=null;
 if(!known)for(const key of fields)result[key]=null;
 if(name==='reimbursements'){
  if(row.cashQty===0){result.productCost=0;result.profit=row.amount;}
  if(row.amountKnown===false){result.amount=null;result.profit=null;}
 }
 return result;
}
module.exports={present};
