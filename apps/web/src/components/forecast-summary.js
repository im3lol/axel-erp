import {esc,fmt,state} from '../core.js';
import {reportHref,scopedHref} from './report-links.js';
export function forecastSummary(summary){
 if(!summary?.projection||summary.explanation)return '';
 const {stages,knownSubtotal,missingContributions}=summary.projection;
 const details=reportHref('forecast','Net Profit',state.account?.id||'all',summary.from,summary.to);
 const cards=stages.map(s=>{
  const rules=[{field:'date',op:'between',value:summary.from,to:summary.to},{field:'shippingState',op:s.stage==='shipped'?'eq':'ne',value:'shipped'}];
  const href=scopedHref('sales',{from:summary.from,to:summary.to,q:'',filters:JSON.stringify({match:'all',rules})});
  return '<section><span>'+esc(s.stage==='shipped'?'طلبات مشحونة':'طلبات منتظرة / غير مكتملة الشحن')+'</span><strong>'+fmt(s.sales)+' <small>ج.م مبيعات</small></strong><p>تكلفة المنتجات: '+fmt(s.cost)+' ج.م<br>الهامش قبل الرسوم: '+fmt(s.margin)+' ج.م<br>بنود بسعر تقديري: '+fmt(s.estimatedLines||0)+'</p><a href="'+esc(href)+'">عرض '+fmt(s.lines)+' بند طلب ←</a></section>';
 }).join('');
 return '<div class="analytics-metrics">'+cards+'<section><span>مجموع مساهمات الربح المتوقع</span><strong>'+fmt(knownSubtotal)+' <small>ج.م</small></strong><p>يشمل أسعار المنتظر التقديرية والرسوم المسجلة فقط؛ مجموع جزئي عند وجود نواقص، وليس صافي ربح نهائي. مكونات بقيمة ناقصة: '+fmt(missingContributions)+'</p><a href="'+esc(details)+'">عرض الحساب والنواقص ←</a></section></div>';
}
