const {metricInputs}=require('@axel/domain/src/financial-integrity');
function reviewActions(scope,summary,metric=null){
 const {from,to}=summary,inputs=metric?new Set(metricInputs[metric]||[]):null,actions=[];
 const href=(page,rules=[])=>'#'+(summary.forecast&&page==='orders'?'sales':page)+'?'+new URLSearchParams({workspace:scope.workspace.id,account:scope.account?.id||'all',from,to,q:'',filters:JSON.stringify({match:'all',rules})});
 const period={field:'date',op:'between',value:from,to},active=summary.forecast?{field:'activityStatus',op:'eq',value:'غير ملغى'}:{field:'salesTreatment',op:'eq',value:'sale'};
 if(summary.missingSales&&(!inputs||inputs.has('sales')))actions.push({key:'sales',count:summary.missingSales,label:'بنود بمبلغ بيع ناقص',description:summary.forecast?'افتح بنود المبيعات المشحونة والمنتظرة في نفس الحساب والفترة؛ المبلغ المفقود لا يُحسب صفرًا.':'افتح بنود المبيعات المشحونة في نفس الحساب والفترة؛ المبلغ المفقود لا يُحسب صفرًا.',href:href('orders',[period,active,{field:'salesStatus',op:'eq',value:'ناقصة'}])});
 if(summary.missingCosts&&(!inputs||inputs.has('orderCost')))actions.push({key:'cost',count:summary.missingCosts,label:'بنود بدون تكلفة مؤكدة',description:'افتح البنود المطلوبة وحدها، ثم راجع ASIN ومصدر التكلفة.',href:href('orders',[period,active,{field:'costStatus',op:'eq',value:'ناقصة'}])});
 if(summary.salesRecognitionIssues&&(!inputs||['sales','soldQuantity','orderCost'].some(k=>inputs.has(k))))actions.push({key:'sales-state',count:summary.salesRecognitionIssues,label:'بنود تحتاج مراجعة حالة البيع',description:'حالة غير معروفة تمنع اعتماد المبيعات؛ راجع حالة الطلب والبند في Amazon.',href:href('orders',[period,{field:'salesTreatment',op:'eq',value:'review'}])});
 if(summary.directOrderIssues)actions.push({key:'orders-api',count:summary.directOrderIssues,label:'طلبات تحتاج مطابقة API',description:'التحديث متوقف لهذه الطلبات لمنع تكرار البنود أو ربط منتج خطأ.',href:href('data-quality',[{field:'issue',op:'eq',value:'مطابقة Orders API تحتاج مراجعة'}])});
 const fees=(summary.fees||[]).filter(f=>!f.complete);
 if(fees.length&&(!metric||metric==='Net Profit'))actions.push({key:'fees',count:fees.length,label:'حسابات بتسويات غير مكتملة',description:'عرض الفترات الناقصة ومصدر الاستكمال لكل حساب.',href:href('data-quality',[{field:'issue',op:'eq',value:'تسويات Amazon غير مكتملة'}])});
 if(!metric||inputs?.has('lifecycle')){
  const groups=new Map();for(const issue of summary.lifecycleIssues||[]){if(!groups.has(issue.reason))groups.set(issue.reason,0);groups.set(issue.reason,groups.get(issue.reason)+1);}
  for(const[reason,count]of groups)actions.push({key:'lifecycle:'+reason,count,label:reason,description:'عرض الحالات المتأثرة والإجراء المطلوب لكل حالة.',href:href('data-quality',[{field:'issue',op:'eq',value:reason}])});
 }
 return actions;
}
module.exports={reviewActions};
