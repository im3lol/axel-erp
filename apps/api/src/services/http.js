class HttpError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>new HttpError(status,message);
const owner=req=>{if(req.user?.role!=='owner')throw fail(403,'هذه العملية متاحة لمالك النظام فقط');};
const finance=req=>{if(!req.user?.canDashboard)throw fail(403,'ليس لديك صلاحية التقارير المالية');};
function boundedNumber(value,fallback,min,max){const n=Number(value??fallback);if(!Number.isInteger(n)||n<min||n>max)throw fail(400,'قيمة غير صالحة');return n;}
module.exports={fail,owner,finance,boundedNumber};
