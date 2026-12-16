const {fail}=require('../../services/http');
const {localizedColumns}=require('@axel/domain/src/display-labels.mjs');
const ENUM_FIELDS=new Set(['priceStatus','shippingState','removalLinkStatus','salesTreatment','salesChannel','itemStatus','account','issue','impact','salesStatus','ledgerStatus','returnLinkStatus','reimbursementLink','status','activityStatus','component','disposition','reason','category','stockAction','reimbStatus','claimStatus','check','source','country','duplicate','eventAr','fc','reasonAr','type','kind','costStatus','role','active','canDashboard','readStatus','result','group','partial','foreignCurrency','originTab','costUsage']);
const OPS={text:['contains','notContains','eq','ne','startsWith','endsWith','in','notIn','empty','notEmpty'],enum:['in','notIn','eq','ne','contains','empty','notEmpty'],number:['eq','ne','gt','gte','lt','lte','between','empty','notEmpty'],date:['eq','ne','gt','gte','lt','lte','between','empty','notEmpty']};
const digits=value=>String(value??'').replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-1632)).replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-1776));
const normalize=value=>digits(value).normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g,'').trim().toLowerCase();
const blank=value=>value==null||String(value).trim()==='';
const cairoDay=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'});
const naturalOrder=new Intl.Collator('en',{numeric:true});
const schemas=new WeakMap();
const label=(col,value)=>col.labels&&Object.hasOwn(col.labels,String(value))?col.labels[String(value)]:'';
function numeric(value){if(blank(value)||typeof value==='boolean')return null;const s=digits(value).trim();if(!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s))return null;const n=Number(s.replace(/,/g,''));return Number.isFinite(n)?n:null;}
function day(value){
 if(blank(value))return null;let s=String(value);
 if(/^\d{4}-\d{2}$/.test(s))s+='-01';
 if(/^\d{4}-\d{2}-\d{2}T/.test(s)){const date=new Date(s);if(isNaN(date))return null;return cairoDay.format(date);}
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||isNaN(Date.parse(s))||new Date(s).toISOString().slice(0,10)!==s)return null;return s;
}
function fields(cols){return localizedColumns(cols).map(col=>({...col,kind:['n','m'].includes(col.t)?'number':col.t==='d'?'date':ENUM_FIELDS.has(col.k)?'enum':'text'}));}
function parse(query,cols){
 const available=fields(cols),map=new Map(available.map(c=>[c.k,c]));let input={match:'all',rules:[]};const raw=query.get('filters');
 if(raw){if(raw.length>16000)throw fail(400,'حجم الفلاتر أكبر من المسموح');try{input=JSON.parse(raw);}catch{throw fail(400,'صيغة الفلاتر غير صالحة');}}
 if(!input||!['all','any'].includes(input.match)||!Array.isArray(input.rules)||input.rules.length>20)throw fail(400,'استخدم حتى 20 شرطًا، مع اختيار كل الشروط أو أي شرط');
 const rules=input.rules.map(rule=>{
  const col=map.get(rule?.field);if(!col||!OPS[col.kind].includes(rule.op))throw fail(400,'حقل أو عملية فلترة غير مسموحة');
  const result={field:col.k,op:rule.op,kind:col.kind,...(col.kind==='enum'?{labels:col.labels}:{})};if(['empty','notEmpty'].includes(rule.op))return result;
  const values=['in','notIn'].includes(rule.op)?rule.value:[rule.value,...(rule.op==='between'?[rule.to]:[])];
  if(!Array.isArray(values)||!values.length||values.length>100)throw fail(400,'اختر من قيمة إلى 100 قيمة للشرط');
  const convert=value=>{
   if(typeof value!=='string'&&typeof value!=='number')throw fail(400,'قيمة الشرط غير صالحة');
   if(String(value).length>500)throw fail(400,'قيمة الشرط طويلة جدًا');
   const parsed=col.kind==='number'?numeric(value):col.kind==='date'?day(value):normalize(value);
   if(parsed===null||parsed==='')throw fail(400,'أكمل قيمة الشرط بتاريخ أو رقم أو نص صالح');return parsed;
  };
  result.values=values.map(convert);
  if(rule.op==='between'&&result.values[0]>result.values[1])throw fail(400,'بداية النطاق يجب ألا تتجاوز نهايته');
  return result;
 });
 const search=normalize(query.get('q')||'');if(search.length>500)throw fail(400,'نص البحث طويل جدًا');
 const sort=query.get('sort')||'';if(sort&&!map.has(sort))throw fail(400,'عمود الترتيب غير صالح');
 const dir=query.get('dir')||'asc';if(!['asc','desc'].includes(dir))throw fail(400,'اتجاه الترتيب غير صالح');
 return {match:input.match,rules,words:search.split(/\s+/).filter(Boolean),sort,dir,fields:available};
}
function matches(row,rule){
 const raw=row[rule.field];const value=rule.kind==='number'?numeric(raw):rule.kind==='date'?day(raw):normalize(raw);
 const empty=blank(raw)||value===null;if(rule.op==='empty')return empty;if(rule.op==='notEmpty')return !empty;
 // Unknown numeric/date values are not zeros and never match numeric/date comparisons.
 if(empty)return false;
 if(rule.kind==='enum'&&rule.op==='contains')return value.includes(rule.values[0])||normalize(label(rule,raw)).includes(rule.values[0]);
 const [a,b]=rule.values;
 switch(rule.op){case'contains':return value.includes(a);case'notContains':return !value.includes(a);case'startsWith':return value.startsWith(a);case'endsWith':return value.endsWith(a);case'eq':return value===a;case'ne':return value!==a;case'gt':return value>a;case'gte':return value>=a;case'lt':return value<a;case'lte':return value<=a;case'between':return value>=a&&value<=b;case'in':return rule.values.includes(value);case'notIn':return !rule.values.includes(value);default:return false;}
}
// Each row's searchable text (normalized values and their Arabic labels) is built once per row set and field
// list, so typing in the search box only runs substring checks. "\u0001" separates fields, so a word can never
// match across two fields.
const searchText=new WeakMap();
function textOf(rows,fields){
 let byFields=searchText.get(rows);if(!byFields){byFields=new Map();searchText.set(rows,byFields);}
 const searchable=fields.filter(col=>col.searchable!==false),key=searchable.map(col=>col.k).join('|');
 if(!byFields.has(key))byFields.set(key,new Map(rows.map(row=>[row,searchable.map(col=>normalize(row[col.k])+'\u0001'+normalize(label(col,row[col.k]))).join('\u0001')])));
 return byFields.get(key);
}
function apply(rows,plan){
 const text=plan.words.length?textOf(rows,plan.fields):null;
 return rows.filter(row=>(!text||plan.words.every(word=>text.get(row).includes(word)))&&(!plan.rules.length||(plan.match==='all'?plan.rules.every(rule=>matches(row,rule)):plan.rules.some(rule=>matches(row,rule)))));
}
function sort(rows,plan){
 if(!plan.sort)return rows;
 const col=plan.fields.find(c=>c.k===plan.sort),sign=plan.dir==='asc'?1:-1;
 const value=row=>col.kind==='number'?numeric(row[col.k]):col.kind==='date'?day(row[col.k]):blank(row[col.k])?null:normalize(row[col.k]);
 return rows.map(row=>({row,value:value(row)})).sort((a,b)=>{const x=a.value,y=b.value;if(x===null||y===null)return x===y?0:x===null?1:-1;return sign*(typeof x==='number'?x-y:naturalOrder.compare(x,y));}).map(item=>item.row);
}
function options(rows,col,search='',limit=100){
 col=localizedColumns([col])[0];
 const term=normalize(search),counts=new Map();
 for(const row of rows){const value=row[col.k];if(blank(value)||(!normalize(value).includes(term)&&!normalize(label(col,value)).includes(term)))continue;const s=String(value);counts.set(s,(counts.get(s)||0)+1);}
 return {values:[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,limit).map(([value,count])=>({value,count})),total:counts.size};
}
function schema(data){if(schemas.has(data))return schemas.get(data);const result=fields(data.cols).map(col=>{const values=col.kind==='enum'?options(data.rows,col):null;return {...col,operators:OPS[col.kind],...(values?{options:values.values,optionCount:values.total}:{})};});schemas.set(data,result);return result;}
module.exports={parse,apply,sort,schema,options,fields,matches,day,numeric,normalize};
// Facets retain the search and every OTHER field constraint. OR cannot be narrowed
// by dropping one rule safely, so in OR mode counts refer to the current result set.
function facetRows(rows,plan,field){return apply(rows,plan.match==='all'?{...plan,rules:plan.rules.filter(r=>r.field!==field)}:plan);}
module.exports.facetRows=facetRows;
