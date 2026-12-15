import {esc} from '../core.js';

export function productDetails(row,columns,cell){
 const used=new Set(['name','title','account']);
 const groups=[['المخزون',['stock','amzAvailable','amzReserved','amzUnfulfillable','amzResearching','amzInbound']],['التكلفة والتسعير',['cost','price','stockValue','costStatus','costSource','costBasis','orig_price','ex_rate','foreignCurrency','duplicate']],['معرّفات المنتج',['sku','asin','fnsku','country','link']]];
 const section=(title,cols)=>cols.length?`<section class="product-detail-section"><h3>${esc(title)}</h3><dl class="record-fields">${cols.map(col=>`<div><dt>${esc(col.label)}</dt><dd>${cell(row,col)}</dd></div>`).join('')}</dl></section>`:'';
 const sections=groups.map(([title,keys])=>{const cols=keys.map(key=>columns.find(col=>col.k===key)).filter(Boolean);cols.forEach(col=>used.add(col.k));return section(title,cols);}).join('');
 return `<div class="record-dialog-heading product-dialog-heading"><div><small>تفاصيل المنتج</small><h2 dir="auto">${esc(row.name||row.title||'اسم المنتج غير مسجّل')}</h2><p>حساب Amazon: <bdi dir="auto">${esc(row.account||'غير مسجّل')}</bdi></p></div><button type="button" class="btn btn-icon" data-detail-close aria-label="إغلاق التفاصيل">×</button></div>${row.costStatus==='ناقصة'?'<p class="record-detail-note">تكلفة هذا المنتج غير متاحة؛ القيم الناقصة لا تعني أن التكلفة صفر.</p>':''}${sections}${section('بيانات إضافية',columns.filter(col=>!used.has(col.k)))}`;
}
