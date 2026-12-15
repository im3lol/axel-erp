import {api,esc,fmt,toast} from '../core.js';
import {composePreset,presetSelected} from './filter-presets.js';
import {localizedColumns} from './display-labels.js';
export const operatorLabels={contains:'يحتوي على',notContains:'لا يحتوي على',eq:'يساوي',ne:'لا يساوي',startsWith:'يبدأ بـ',endsWith:'ينتهي بـ',in:'واحد من القيم',notIn:'ليس ضمن القيم',gt:'أكبر من / بعد',gte:'من (شامل)',lt:'أقل من / قبل',lte:'حتى (شامل)',between:'بين قيمتين (شامل)',empty:'فارغ / غير معروف',notEmpty:'غير فارغ / معروف'};
const clone=value=>JSON.parse(JSON.stringify(value));
const emptyFilters=()=>({match:'all',rules:[]});
export function readFilterState(key){try{const value=JSON.parse(localStorage.getItem(key));return value&&typeof value.q==='string'&&Array.isArray(value.filters?.rules)?value:{q:'',filters:emptyFilters()};}catch{return {q:'',filters:emptyFilters()};}}
export function mountSmartFilter(root,{meta,initial,key,onChange,name,extra={},onDirtyChange=()=>{}}){
 let applied=clone(initial),draft=clone(initial.filters),timer=null,disposed=false,draftRevision=0;
 const columns=localizedColumns(meta.columns);const field=k=>columns.find(c=>c.k===k);
 const savedKey=key+':saved';let saved=[];try{saved=JSON.parse(localStorage.getItem(savedKey))||[];}catch{}
 const dateColumn=columns.find(col=>col.kind==='date'&&col.k!=='month');
 const primaryFields={'report-details':['component','costStatus'],'data-quality':['issue','impact'],sales:['shippingState','status','priceStatus','costStatus'],orders:['salesTreatment','status','salesChannel','priceStatus','costStatus'],inventory:['country','costStatus'],'sheet-costs':['country','costStatus'],returns:['disposition','category'],claims:['claimStatus','disposition'],ledger:['eventAr','disposition'],shipments:['check','status'],transactions:['type','source'],reimbursements:['reason'],losses:['reason'],notifications:['readStatus'],'sync-jobs':['status','type'],'sync-logs':['result'],users:['role','active'],removals:['type','status'],reorder:['country'],monthly:['partial']};
 const quickColumns=['account',...(primaryFields[name]||['status','country','category','readStatus','costStatus'])].map(key=>columns.find(col=>col.k===key&&col.kind==='enum'&&col.options?.length)).filter(Boolean).slice(0,4);
 const searchHints={'report-details':'رقم الطلب، ASIN، SKU أو سبب نقص القيمة','data-quality':'نوع النقص، ASIN، SKU أو الإجراء المطلوب',orders:'رقم الطلب، SKU، ASIN أو اسم المنتج',inventory:'SKU، ASIN، FNSKU أو اسم المنتج','sheet-costs':'SKU، الحساب أو اسم المنتج',shipments:'رقم الشحنة، SKU أو اسم المنتج',returns:'رقم الطلب، SKU أو سبب المرتجع',transactions:'رقم الطلب، نوع المعاملة أو الوصف',notifications:'عنوان الإشعار أو نوعه'};
 root.innerHTML=`<section class="card smart-filter list-filter"><div class="list-search-row"><label class="list-search"><span aria-hidden="true">⌕</span><input class="form-control" type="search" data-search placeholder="${esc(searchHints[name]||'ابحث في بيانات الجدول…')}" aria-label="بحث شامل في الجدول" value="${esc(initial.q)}"><button type="button" class="search-clear" data-search-clear aria-label="مسح البحث">×</button></label><button type="button" class="btn btn-outline-primary" data-toggle aria-expanded="false">الفلاتر المتقدمة <span data-filter-count></span></button><button type="button" class="btn btn-primary" data-apply>تطبيق الفلاتر</button><button type="button" class="btn" data-reset>مسح الكل</button></div>${dateColumn||quickColumns.length?`<form class="list-quick-filters" data-quick-form>${dateColumn?`<label>${esc(dateColumn.label)} من<input class="form-control" type="date" lang="en" data-quick-from aria-label="${esc(dateColumn.label)} من"></label><label>إلى<input class="form-control" type="date" lang="en" data-quick-to aria-label="${esc(dateColumn.label)} إلى"></label>`:''}${quickColumns.map(col=>`<label>${esc(col.label)}<select class="form-select" data-quick-enum="${col.k}" aria-label="${esc(col.label)} سريع"><option value="">الكل</option>${col.options.map(option=>`<option value="${esc(option.value)}">${esc(col.labels?.[String(option.value)]||option.value)}${option.count==null?'':' ('+fmt(option.count)+')'}</option>`).join('')}</select></label>`).join('')}</form><small class="quick-filter-hint" data-quick-hint hidden>وضع «أي شرط» مفعّل؛ استخدم الفلاتر المتقدمة لتعديل الشروط.</small>`:''}${meta.presets?.length?`<div class="filter-presets" aria-label="فلاتر سريعة">${meta.presets.map((p,i)=>`<button type="button" class="filter-preset" data-preset="${i}">${esc(p.label)} <span data-preset-count="${i}"></span></button>`).join('')}</div>`:''}<div class="filter-chips" aria-live="polite"></div><details class="advanced-filters"><summary class="visually-hidden">شروط الفلترة المتقدمة</summary><div class="filter-match"><span>السجلات التي تحقق</span><select class="form-select form-select-sm" data-match aria-label="طريقة جمع شروط الفلترة"><option value="all">كل الشروط</option><option value="any">أي شرط</option></select></div><div class="filter-rules"></div><div class="filter-actions"><button type="button" class="btn btn-sm" data-add ${columns.length?'':'disabled'}>＋ إضافة شرط</button></div></details><div class="filter-error" role="alert"></div><details class="saved-filter-panel"><summary>العروض المحفوظة</summary><div class="filter-saved"><select class="form-select form-select-sm" data-saved aria-label="الفلاتر المحفوظة"></select><input class="form-control form-control-sm" data-save-name placeholder="اسم العرض الحالي" aria-label="اسم الفلتر المحفوظ" maxlength="50"><button type="button" class="btn btn-sm" data-save>حفظ العرض</button><button type="button" class="btn btn-sm text-danger" data-delete-saved>حذف</button></div></details></section>`;
 const $=selector=>root.querySelector(selector),rulesRoot=$('.filter-rules'),details=$('.advanced-filters');
 const scopeHint=document.createElement('p');scopeHint.className='filter-context-hint';scopeHint.textContent='الأعداد حسب البحث والفلاتر المطبّقة · الاختصار يحافظ على الحساب والفترة والشروط الأخرى؛ اضغطه مرة ثانية لإزالته.';$('.list-search-row').after(scopeHint);
 const draftHint=document.createElement('p');draftHint.className='filter-draft-state';draftHint.setAttribute('role','status');draftHint.hidden=true;$('.list-search-row').after(draftHint);
 $('[data-match]').value=draft.match;
 function savedOptions(){$('[data-saved]').innerHTML='<option value="">فلاتر محفوظة…</option>'+saved.map((s,i)=>`<option value="${i}">${esc(s.name)}</option>`).join('');}
 function showError(text){$('.filter-error').textContent=text;}
 async function commit(filters,q=$('[data-search]').value,keepDraft=false){
  const next={q,filters:clone(filters)};
  const quickAtStart=readQuick(),baselineAtStart={...quickBaseline},draftAtStart=draftRevision,searchAtStart=$('[data-search]').value;
  try{showError('');const changed=await onChange(next);if(changed===false||disposed)return;const currentQuick=readQuick(),preserveQuick=new Set(Object.keys(currentQuick).filter(key=>currentQuick[key]!==quickAtStart[key]||keepDraft&&currentQuick[key]!==baselineAtStart[key]));applied=next;const preserveDraft=keepDraft||draftRevision!==draftAtStart;if(!preserveDraft)draft=clone(filters);if($('[data-search]').value===searchAtStart)$('[data-search]').value=q;$('[data-match]').value=draft.match;try{localStorage.setItem(key,JSON.stringify(next));}catch{}if(!preserveDraft)renderRules();renderChips(preserveQuick);}
  catch(error){if(!disposed)showError(error.message);}
 }
 function renderChips(preserveQuick=new Set()){
  const nodes=[];if(applied.q)nodes.push(`<button type="button" class="filter-chip" data-clear-search>بحث: ${esc(applied.q)} ×</button>`);
  applied.filters.rules.forEach((rule,i)=>{const col=field(rule.field);const label=v=>col?.labels?.[String(v)]||String(v??'');const value=Array.isArray(rule.value)?rule.value.map(label).join('، '):label(rule.value);nodes.push(`<button type="button" class="filter-chip" data-remove-applied="${i}">${esc(col?.label||rule.field)} ${esc(operatorLabels[rule.op])} <bdi dir="${['date','number'].includes(col?.kind)?'ltr':'auto'}">${esc(value)}${rule.to?' → '+esc(rule.to):''}</bdi> ×</button>`);});
  syncQuick(preserveQuick);$('[data-filter-count]').textContent=applied.filters.rules.length?'('+applied.filters.rules.length+')':'';
  root.querySelectorAll('[data-preset]').forEach(button=>{const active=presetSelected(applied.filters,meta.presets[+button.dataset.preset].filters);button.classList.toggle('is-active',active);button.setAttribute('aria-pressed',String(active));});
  $('.filter-chips').innerHTML=nodes.length?`<span class="filter-chip-hint">${applied.filters.match==='any'?'أي شرط':'كل الشروط'}</span>`+nodes.join(''):'';
  root.querySelectorAll('[data-remove-applied]').forEach(b=>b.onclick=()=>commit({...applied.filters,rules:applied.filters.rules.filter((_,i)=>i!==+b.dataset.removeApplied)}));
  if($('[data-clear-search]'))$('[data-clear-search]').onclick=()=>commit(applied.filters,'');
 }
 function valueControls(rule,index){
  const col=field(rule.field);if(['empty','notEmpty'].includes(rule.op))return '<span class="filter-value-note">يشمل القيم المفقودة، ولا يعتبرها صفرًا</span>';
  if(col.kind==='enum')return `<details class="filter-value-picker"><summary>${Array.isArray(rule.value)&&rule.value.length?rule.value.length+' قيم محددة':rule.value&&!Array.isArray(rule.value)?esc(col.labels?.[rule.value]||rule.value):'اختر القيم…'}</summary><input type="search" class="form-control form-control-sm" data-option-search="${index}" aria-label="بحث في قيم ${esc(col.label)}" placeholder="ابحث في القيم المتاحة…"><div data-option-list="${index}"></div><div class="filter-custom-value"><input class="form-control form-control-sm" data-custom-value="${index}" placeholder="أو أدخل قيمة مطابقة" aria-label="قيمة مطابقة"><button type="button" class="btn btn-sm" data-add-value="${index}">إضافة</button></div><small>القيم من النطاق المختار · يمكن البحث في جميع القيم</small></details>`;
  if(['in','notIn'].includes(rule.op))return `<textarea class="form-control" rows="2" data-value="${index}" aria-label="قيم الشرط" placeholder="كل قيمة في سطر">${esc(Array.isArray(rule.value)?rule.value.join('\n'):'')}</textarea>`;
  const type=col.kind==='date'?(col.k==='month'?'month':'date'):col.kind==='number'?'number':'text';
  return `<div class="filter-range"><input class="form-control" lang="en" type="${type}" ${type==='number'?'step="any"':''} data-value="${index}" value="${esc(rule.value??'')}" aria-label="${rule.op==='between'?'بداية النطاق':'قيمة الشرط'}" placeholder="${col.kind==='number'?'القيمة':'اكتب القيمة…'}">${rule.op==='between'?`<span>إلى</span><input class="form-control" lang="en" type="${type}" ${type==='number'?'step="any"':''} data-to="${index}" value="${esc(rule.to??'')}" aria-label="نهاية النطاق">`:''}</div>`;
 }
 function optionList(index,values){
  const rule=draft.rules[index],col=field(rule.field),container=$(`[data-option-list="${index}"]`);if(!container)return;
  const selected=Array.isArray(rule.value)?rule.value:rule.value?[String(rule.value)]:[];
  const combined=[...new Map([...selected.map(value=>({value,count:null})),...values].map(v=>[v.value,v])).values()];
  const multiple=['in','notIn'].includes(rule.op);
  container.innerHTML=combined.length?combined.map((v,i)=>`<label class="filter-option"><input type="${multiple?'checkbox':'radio'}" name="${esc(key)}-${index}" value="${esc(v.value)}" ${selected.includes(v.value)?'checked':''}><span>${esc(col.labels?.[v.value]||v.value)}</span><small>${v.count==null?'محدد':fmt(v.count)}</small></label>`).join(''):'<p class="help-text p-2 mb-0">لا توجد قيم مطابقة. يمكنك إدخال القيمة يدويًا.</p>';
  container.querySelectorAll('input').forEach(input=>input.onchange=()=>{if(multiple){const current=new Set(Array.isArray(rule.value)?rule.value:[]);input.checked?current.add(input.value):current.delete(input.value);rule.value=[...current];}else rule.value=input.value;const summary=container.closest('details').querySelector('summary');summary.textContent=multiple?rule.value.length+' قيم محددة':col.labels?.[rule.value]||rule.value;});
 }
 function renderRules(){
  rulesRoot.innerHTML=draft.rules.length?draft.rules.map((rule,index)=>{const col=field(rule.field)||columns[0];return `<div class="filter-rule"><select class="form-select" data-field="${index}" aria-label="عمود الشرط ${index+1}">${columns.map(c=>`<option value="${c.k}" ${c.k===col.k?'selected':''}>${esc(c.label)}</option>`).join('')}</select><select class="form-select" data-op="${index}" aria-label="عملية الشرط ${index+1}">${col.operators.map(op=>`<option value="${op}" ${op===rule.op?'selected':''}>${esc(operatorLabels[op])}</option>`).join('')}</select><div class="filter-rule-value">${valueControls(rule,index)}</div><button type="button" class="btn btn-icon btn-sm" data-remove="${index}" aria-label="حذف الشرط ${index+1}">×</button></div>`;}).join(''):'<p class="help-text mb-2">أضف شروطًا حسب أي عمود: نطاق تاريخ أو رقم، قيم متعددة، نص مطابق أو جزئي، أو بيانات مفقودة.</p>';
  root.querySelectorAll('[data-field]').forEach(el=>el.onchange=()=>{const col=field(el.value);draft.rules[+el.dataset.field]={field:col.k,op:col.kind==='enum'?'in':col.kind==='number'||col.kind==='date'?'between':'contains',value:col.kind==='enum'?[]:''};renderRules();});
  root.querySelectorAll('[data-op]').forEach(el=>el.onchange=()=>{const r=draft.rules[+el.dataset.op];r.op=el.value;if(['in','notIn'].includes(r.op)&&!Array.isArray(r.value))r.value=r.value?[r.value]:[];else if(!['in','notIn'].includes(r.op)&&Array.isArray(r.value))r.value=r.value[0]||'';renderRules();});
  root.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{draft.rules.splice(+el.dataset.remove,1);renderRules();});
  root.querySelectorAll('[data-value]').forEach(el=>el.oninput=()=>{const r=draft.rules[+el.dataset.value];r.value=['in','notIn'].includes(r.op)?el.value.split('\n').map(v=>v.trim()).filter(Boolean):el.value;});
  root.querySelectorAll('[data-to]').forEach(el=>el.oninput=()=>draft.rules[+el.dataset.to].to=el.value);
  draft.rules.forEach((r,i)=>{const col=field(r.field);if(col?.kind!=='enum'||['empty','notEmpty'].includes(r.op))return;optionList(i,col.options||[]);const search=$(`[data-option-search="${i}"]`);let optionTimer,sequence=0;search.oninput=()=>{clearTimeout(optionTimer);const current=++sequence;optionTimer=setTimeout(async()=>{try{const data=await api('/api/views/'+name+'/options?'+new URLSearchParams({...extra,q:applied.q,filters:JSON.stringify(applied.filters),field:r.field,optionQ:search.value}));if(!disposed&&current===sequence&&draft.rules[i]===r)optionList(i,data.values);}catch(e){toast(e.message,true);}},250);};$(`[data-add-value="${i}"]`).onclick=()=>{const value=$(`[data-custom-value="${i}"]`).value.trim();if(!value)return;if(['in','notIn'].includes(r.op))r.value=[...new Set([...(Array.isArray(r.value)?r.value:[]),value])];else r.value=value;optionList(i,col.options||[]);search.closest('details').querySelector('summary').textContent=Array.isArray(r.value)?r.value.length+' قيم محددة':r.value;};});
 }
 $('[data-add]').onclick=()=>{if(draft.rules.length>=20)return showError('الحد الأقصى 20 شرطًا');const col=columns[0];draftRevision++;draft.rules.push({field:col.k,op:col.kind==='enum'?'in':col.kind==='date'||col.kind==='number'?'between':'contains',value:col.kind==='enum'?[]:''});details.open=true;renderRules();markDirty();};
 $('[data-toggle]').onclick=()=>{details.open=!details.open;};details.ontoggle=()=> $('[data-toggle]').setAttribute('aria-expanded',String(details.open));
 $('[data-match]').onchange=e=>draft.match=e.target.value;
 $('[data-apply]').onclick=applyDraft;
 $('[data-reset]').onclick=()=>{clearTimeout(timer);commit(emptyFilters(),'');};
 $('[data-search-clear]').onclick=()=>{clearTimeout(timer);void commit(applied.filters,'');};
 $('[data-search]').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();clearTimeout(timer);void commit(applied.filters,event.target.value,true);}};
 $('[data-search]').oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>commit(applied.filters,$('[data-search]').value,true),400);};
 root.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
  clearTimeout(timer);mergeQuick();if(draft.match==='any'&&draft.rules.length)return showError('حوّل طريقة الجمع إلى كل الشروط قبل استخدام الاختصارات، للحفاظ على معنى الفلتر');
  const preset=meta.presets[+b.dataset.preset].filters;
  const next=presetSelected(draft,preset)?{...draft,rules:draft.rules.filter(rule=>!preset.rules.some(r=>JSON.stringify(r)===JSON.stringify(rule)))}:composePreset(draft,preset);
  if(next.rules.length>20)return showError('الحد الأقصى 20 شرطًا؛ احذف شرطًا قبل إضافة الاختصار');commit(next);
 });
 $('[data-save]').onclick=()=>{if(isDirty())return showError('طبّق التغييرات أولًا قبل حفظ العرض');const name=$('[data-save-name]').value.trim();if(!name)return showError('اكتب اسمًا للفلتر المحفوظ');saved=saved.filter(v=>v.name!==name);saved.unshift({name,state:clone(applied)});saved=saved.slice(0,10);try{localStorage.setItem(savedKey,JSON.stringify(saved));savedOptions();$('[data-save-name]').value='';toast('تم حفظ الفلتر على هذا الجهاز');}catch{showError('تعذّر حفظ الفلتر في المتصفح');}};
 $('[data-saved]').onchange=e=>{if(e.target.value==='')return;const item=saved[+e.target.value];commit(item.state.filters,item.state.q);};
 $('[data-delete-saved]').onclick=()=>{const i=$('[data-saved]').value;if(i==='')return;saved.splice(+i,1);localStorage.setItem(savedKey,JSON.stringify(saved));savedOptions();};
 let quickBaseline={};
 function readQuick(){return{from:$('[data-quick-from]')?.value||'',to:$('[data-quick-to]')?.value||'',...Object.fromEntries(quickColumns.map(col=>[col.k,$('[data-quick-enum="'+col.k+'"]').value]))};}
 function isDirty(){const quick=readQuick();return $('[data-search]').value!==applied.q||JSON.stringify(draft)!==JSON.stringify(applied.filters)||Object.keys(quick).some(key=>quick[key]!==quickBaseline[key]);}
 function markDirty(){const dirty=isDirty();draftHint.hidden=!dirty;draftHint.textContent=dirty?'تغييرات لم تُطبّق بعد · النتائج الحالية لم تتغير. طبّق التغييرات قبل التصدير.':'';onDirtyChange(dirty);}
 function draftEdited(event){
  if(event.target.closest('[data-quick-form]')){mergeQuick();draftRevision++;renderRules();}
  else if(event.target.closest('.advanced-filters')||event.target.matches('[data-field],[data-op],[data-value],[data-to]')){draftRevision++;syncQuick();}
  markDirty();
 }
 root.addEventListener('input',draftEdited);
 root.addEventListener('change',draftEdited);
 root.addEventListener('click',event=>{if(event.target.closest('[data-remove],[data-add-value]')){draftRevision++;syncQuick();markDirty();}});
 function syncQuick(preserveQuick=new Set()){
  const before=readQuick();
  const rules=draft.rules,dateRule=dateColumn&&rules.find(rule=>rule.field===dateColumn.k);
  if(dateColumn){$('[data-quick-from]').value=dateRule?(dateRule.op==='between'||dateRule.op==='gte'||dateRule.op==='eq'?dateRule.value||'':''):'';$('[data-quick-to]').value=dateRule?(dateRule.op==='between'?dateRule.to||'':dateRule.op==='lte'||dateRule.op==='eq'?dateRule.value||'':''):'';}
  for(const col of quickColumns){const rule=rules.find(rule=>rule.field===col.k),value=rule?.op==='eq'?rule.value:rule?.op==='in'&&rule.value?.length===1?rule.value[0]:'';$('[data-quick-enum="'+col.k+'"]').value=value||'';}
  quickBaseline={from:$('[data-quick-from]')?.value||'',to:$('[data-quick-to]')?.value||'',...Object.fromEntries(quickColumns.map(col=>[col.k,$('[data-quick-enum="'+col.k+'"]').value]))};
  if(preserveQuick.has('from')&&$('[data-quick-from]'))$('[data-quick-from]').value=before.from;if(preserveQuick.has('to')&&$('[data-quick-to]'))$('[data-quick-to]').value=before.to;for(const col of quickColumns)if(preserveQuick.has(col.k))$('[data-quick-enum="'+col.k+'"]').value=before[col.k];
  const or=draft.match==='any'&&rules.length>0;root.querySelectorAll('[data-quick-form] input,[data-quick-form] select,[data-quick-form] button').forEach(el=>el.disabled=or);if($('[data-quick-hint]'))$('[data-quick-hint]').hidden=!or;
  $('[data-search-clear]').hidden=!applied.q;
  markDirty();
 }
 function mergeQuick(){
  if(draft.match==='any'&&draft.rules.length)return;
  let rules=clone(draft.rules);
  if(dateColumn){const from=$('[data-quick-from]').value,to=$('[data-quick-to]').value;if(from!==quickBaseline.from||to!==quickBaseline.to){rules=rules.filter(rule=>rule.field!==dateColumn.k);if(from||to)rules.push({field:dateColumn.k,op:from&&to?'between':from?'gte':'lte',value:from||to,...(from&&to?{to}:{})});}}
  for(const col of quickColumns){const value=$('[data-quick-enum="'+col.k+'"]').value;if(value===quickBaseline[col.k])continue;rules=rules.filter(rule=>rule.field!==col.k);if(value)rules.push({field:col.k,op:'eq',value});}
  draft={...draft,rules};quickBaseline=readQuick();
 }
 function applyDraft(){
  clearTimeout(timer);mergeQuick();
  if(draft.rules.some(rule=>rule.op==='between'&&field(rule.field)?.kind==='date'&&rule.value&&rule.to&&rule.value>rule.to))return showError('بداية الفترة يجب أن تكون قبل نهايتها');
  void commit(draft);
 }
 if($('[data-quick-form]'))$('[data-quick-form]').onsubmit=event=>{event.preventDefault();applyDraft();};
 const idColumns=columns.filter(c=>['asin','sku','fnsku','orderId','order','po','reference','reimbursementId'].includes(c.k));
 if(idColumns.length){const batch=document.createElement('details');batch.className='batch-filter';batch.innerHTML='<summary>مطابقة قائمة أكواد أو طلبات</summary><p>مطابقة تامة لأي كود من القائمة، مع الحفاظ على باقي الفلاتر · حتى 100 كود، كل كود في سطر.</p><div><select class="form-select" data-batch-field aria-label="نوع الأكواد">'+idColumns.map(c=>'<option value="'+c.k+'">'+esc(c.label)+'</option>').join('')+'</select><textarea class="form-control" data-batch-values dir="ltr" rows="3" aria-label="الأكواد المراد مطابقتها" placeholder="كل كود في سطر"></textarea><button type="button" class="btn btn-outline-primary" data-batch-apply>مطابقة القائمة</button></div>';
  $('.filter-chips').before(batch);batch.querySelector('[data-batch-apply]').onclick=()=>{mergeQuick();if(draft.match==='any'&&draft.rules.length)return showError('مطابقة القائمة تحتاج وضع كل الشروط للحفاظ على باقي الفلاتر');const values=[...new Set(batch.querySelector('textarea').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];if(!values.length||values.length>100)return showError('أدخل من 1 إلى 100 كود، كل كود في سطر');const filters=composePreset(draft,{match:'all',rules:[{field:batch.querySelector('select').value,op:'in',value:values}]});if(filters.rules.length>20)return showError('الحد الأقصى 20 شرطًا');void commit(filters);};
 }
 function updateMeta(facets={},counts=[]){
  for(const col of quickColumns){if(!facets?.[col.k])continue;const select=$('[data-quick-enum="'+col.k+'"]'),selected=select.value;col.options=facets[col.k].values;const opts=[...col.options];if(selected&&!opts.some(o=>o.value===selected))opts.unshift({value:selected,count:0});select.innerHTML='<option value="">الكل</option>'+opts.map(o=>'<option value="'+esc(o.value)+'">'+esc(col.labels?.[o.value]||o.value)+' ('+fmt(o.count)+')</option>').join('');select.value=selected;}
  root.querySelectorAll('[data-preset-count]').forEach(el=>{const count=counts[+el.dataset.presetCount];el.textContent=count==null?'':'('+fmt(count)+')';});
 }
 renderRules();renderChips();savedOptions();
 return {updateMeta,getState:()=>clone(applied),setState:next=>commit(next.filters,next.q),restoreApplied:()=>{clearTimeout(timer);draft=clone(applied.filters);$('[data-search]').value=applied.q;$('[data-match]').value=draft.match;showError('');renderRules();renderChips();},dispose:()=>{disposed=true;clearTimeout(timer);}};
}

