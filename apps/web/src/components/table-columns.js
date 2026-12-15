// Widths belong to column meaning, never to the length of a particular record.
const prose=new Set(['name','title','description','comments','text','error','metric','filename','fix','impact','reason','missingReason','costReason','costReview','feeTreatment','reimbursementLink','reimbursementIds','orderLinkStatus','returnLinkStatus']);
const identifiers=new Set(['sku','asin','fnsku','orderId','order','po','reference','reimbursementId','originalReimbursementId','caseId','username']);
export function columnLayout(col){
 if(col.t==='l')return {width:170,kind:'link'};
 if(col.t==='m'||col.t==='n')return {width:150,kind:'number'};
 if(col.k==='period')return {width:220,kind:'text'};
 if(col.t==='d')return {width:180,kind:'date'};
 if(identifiers.has(col.k))return {width:190,kind:'identifier'};
 if(prose.has(col.k))return {width:col.k==='fix'?360:280,kind:'text'};
 return {width:190,kind:'text'};
}
