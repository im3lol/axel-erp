import {api,esc,dateTime} from '../core.js';
const amount=value=>value==null?'غير متاحة':new Intl.NumberFormat('en-US',{maximumFractionDigits:6}).format(value);
const countryName=value=>({US:'أمريكا · US',UK:'بريطانيا · UK',Germany:'ألمانيا',Japan:'اليابان',Egypt:'مصر',Paris:'فرنسا · Paris'}[value]||value||'بلد غير مسجّل');
const modeName=value=>({auto:'تلقائي',country:'بلد محدد',manual:'يدوي'}[value]||value);
export function mountProductCosts(root,{asin,account,workspace,onSaved=async()=>{}}){
 let active=true,saving=false,dirty=false,data=null,sequence=0;
 const path='/api/product-costs/'+encodeURIComponent(asin)+'?'+new URLSearchParams({workspace,account});
 const live=()=>active&&root.isConnected;
 const event=(form,name)=>form.dispatchEvent(new CustomEvent('axel:form-'+name,{bubbles:true}));
 function render(){
  if(!live())return;
  dirty=false;
  root.innerHTML=`<div class="cost-effective"><span>التكلفة المستخدمة الآن · ${esc(data.account.name)} · <bdi>${esc(data.asin)}</bdi></span><strong><bdi>${amount(data.effective.cost)}</bdi> EGP</strong><span>${esc(data.effective.cost==null?data.effective.reason:data.effective.basis)}</span></div>
  <h3>تكاليف المنتج حسب بلد الشراء</h3><p class="help-text">Office Price تكلفة الوحدة بالجنيه المصري (EGP). بلد الشراء ليس بالضرورة سوق البيع في Amazon.</p>
  ${data.offers.length?`<div class="cost-offers-scroll"><table class="table cost-offers"><thead><tr><th>البلد</th><th>Office Price · EGP</th><th>السعر الأصلي</th><th>المرجع / SKU</th></tr></thead><tbody>${data.offers.map(o=>`<tr><td>${esc(countryName(o.country))}${data.selection.mode==='country'&&o.country===data.selection.country?'<span class="cost-choice-tag">البلد المختار</span>':''}</td><td><bdi>${amount(o.cost)}</bdi></td><td>${o.originalPrice==null?'—':`<bdi>${amount(o.originalPrice)} ${esc(o.foreignCurrency||'')}</bdi>${o.foreignCurrency?'':' <small>العملة غير محددة</small>'}`}</td><td><bdi dir="auto">${esc(o.sourceTab||o.source)}${o.sourceRow?' · صف '+esc(o.sourceRow):''}</bdi><br><bdi dir="ltr">${esc(o.sku)}</bdi></td></tr>`).join('')}</tbody></table></div>`:'<p class="alert alert-warning">لا توجد تكلفة في مرجع المنتجات لهذا ASIN. يمكنك اعتماد تكلفة يدوية.</p>'}
  ${data.canEdit?`<form data-protect-draft class="product-cost-form"><h3>اختار التكلفة التي يستخدمها السيستم</h3><label class="form-label">مصدر التكلفة<select class="form-select" name="mode">${['auto','country','manual'].map(m=>`<option value="${m}" ${data.selection.mode===m?'selected':''}>${esc(modeName(m))}</option>`).join('')}</select></label>
  <p data-auto-help class="help-text">التلقائي يعتمد تكلفة ASIN عندما تكون واحدة؛ اختلاف تكاليف البلدان يتركها غير معتمدة حتى تختار.</p>
  <label class="form-label" data-country-field>بلد التكلفة<select class="form-select" name="country"><option value="">اختر البلد</option>${data.countries.map(c=>`<option value="${esc(c.country)}" ${c.selectable?'':'disabled'} ${c.country===data.selection.country?'selected':''}>${esc(countryName(c.country))} · ${c.selectable?amount(c.cost)+' EGP':esc(c.status)}</option>`).join('')}</select></label>
  <div data-manual-fields><label class="form-label">تكلفة الوحدة اليدوية · EGP<input class="form-control" name="manualCost" type="number" lang="en" dir="ltr" min="0" max="1000000000" step="0.000001" value="${esc(data.selection.manualCost??'')}"></label><label class="form-label">ملاحظة / سبب التكلفة<textarea class="form-control" name="manualNote" maxlength="500">${esc(data.selection.manualNote)}</textarea></label></div>
  <p class="record-detail-note">اختيارك محفوظ لهذا ASIN داخل حساب ${esc(data.account.name)} ويشمل كل أكواده. يتغير تقييم المخزون والبنود التي لم تُحفظ تكلفتها بعد؛ تكاليف الطلبات والتعويضات السابقة تُراجع عند قراءة الشيت التالية، مع تسجيل كل تغيير. تكلفة البلد تتبع تحديث الشيت، والتكلفة اليدوية لا تتغير معه.</p>
  <div class="cost-form-actions"><button class="btn btn-primary" type="submit">حفظ واعتماد التكلفة</button><button class="btn" type="button" data-reload-cost>إعادة تحميل المرجع</button></div><p data-cost-message role="status" aria-live="polite"></p></form>`:'<p class="help-text">تعديل التكلفة متاح لمالك النظام.</p>'}
  ${data.history.length?`<details class="cost-history"><summary>سجل اختيارات التكلفة (${data.history.length})</summary><ul>${data.history.map(h=>`<li>${esc(dateTime(h.at))} · ${esc(h.by)} · ${esc(modeName(h.selection.mode))}${h.selection.country?' · '+esc(countryName(h.selection.country)):''} · <bdi>${amount(h.selection.effectiveCost)} EGP</bdi>${h.selection.manualNote?' · '+esc(h.selection.manualNote):''}</li>`).join('')}</ul></details>`:''}`;
  const form=root.querySelector('form');if(!form)return;
  const fields=form.elements;
  const toggle=()=>{const m=fields.mode.value;root.querySelector('[data-country-field]').hidden=m!=='country';fields.country.disabled=m!=='country';fields.country.required=m==='country';root.querySelector('[data-manual-fields]').hidden=m!=='manual';fields.manualCost.disabled=m!=='manual';fields.manualCost.required=m==='manual';fields.manualNote.disabled=m!=='manual';root.querySelector('[data-auto-help]').hidden=m!=='auto';};toggle();
  form.oninput=()=>{dirty=true;};form.onchange=()=>{dirty=true;toggle();};
  root.querySelector('[data-reload-cost]').onclick=()=>{if(!dirty||window.confirm('إعادة التحميل ستتجاهل التغييرات غير المحفوظة. متابعة؟'))load();};
  form.onsubmit=async e=>{
   e.preventDefault();if(saving||!form.reportValidity())return;
   const body={mode:fields.mode.value,country:fields.country.value,version:data.selection.version,sourceRevision:data.sourceRevision,...(fields.mode.value==='manual'?{manualCost:fields.manualCost.value,manualNote:fields.manualNote.value}:{})};
   saving=true;event(form,'saving');const controls=[...form.elements];controls.forEach(el=>el.disabled=true);
   try{const updated=await api(path,body,false);data=updated;dirty=false;event(form,'saved');if(live()){render();root.querySelector('[data-cost-message]').textContent='تم حفظ واعتماد التكلفة.';root.querySelector('[type=submit]').focus();}await onSaved();}
   catch(error){event(form,'failed');if(live()){const message=root.querySelector('[data-cost-message]');message.textContent=error.message;message.className='alert alert-danger';}}
   finally{saving=false;if(form.isConnected){controls.forEach(el=>el.disabled=false);toggle();}}
  };
 }
 async function load(){const id=++sequence;dirty=false;root.innerHTML='<p role="status">جاري قراءة تكاليف المنتج…</p>';try{const result=await api(path,undefined,false);if(live()&&id===sequence){data=result;render();}}catch(error){if(live()&&id===sequence){root.innerHTML='<p class="alert alert-danger">'+esc(error.message)+'</p><button class="btn" data-retry-cost>إعادة المحاولة</button>';root.querySelector('button').onclick=load;}}}
 load();
 return {canClose(){return !saving&&(!dirty||window.confirm('عندك تعديل تكلفة لم يُحفظ. إغلاق وتجاهل التعديل؟'));},dispose(){active=false;sequence++;}};
}
