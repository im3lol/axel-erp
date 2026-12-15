import{api,esc,fmt,state,dateTime}from'../core.js';
const egp=value=>value===null||value===undefined?'غير متاحة':`<bdi dir="ltr">${fmt(value)}</bdi> ج.م`;
const KIND={expense:'مصروف',income:'دخل',adjustment:'تسوية',payout:'تحويل'};
export function expensesView(data){
 const cards=[['مصاريف أمازون',data.totals.expenses,'الإعلانات والتخزين والاشتراك ورسوم الخدمات'],['تعويضات المخزون',data.totals.income,'وحدات ضاعت أو اتلفت في المخزن'],['تسويات ومكافآت',data.totals.adjustments,''],['تحويلات للبنك',data.totals.payouts,'ليست مصروفًا']];
 const keys=data.categories.map(c=>c.key);
 const table=(head,rows)=>`<div class="table-responsive" role="region" tabindex="0"><table class="table table-vcenter"><thead><tr>${head.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
 return `<div class="order-metrics">${cards.map(([label,value,note])=>`<section class="card"><div class="card-body"><span>${label}</span><strong>${egp(value)}</strong><small>${note}</small></div></section>`).join('')}</div>`+
 `<section class="card"><div class="card-body"><h3 class="card-title">حسب النوع</h3>${data.categories.length?table(['النوع','التصنيف','عدد الحركات','الإجمالي','منه مؤجّل'],data.categories.map(c=>`<tr><td>${esc(c.label)}</td><td>${esc(KIND[c.kind])}</td><td>${fmt(c.count)}</td><td>${egp(c.total)}</td><td>${c.deferred?egp(c.deferred):'—'}</td></tr>`)):'<p class="text-secondary">لا توجد حركات في الفترة المختارة</p>'}</div></section>`+
 (data.byAccount.length>1?`<section class="card"><div class="card-body"><h3 class="card-title">حسب الحساب</h3>${table(['الحساب','مصاريف','تعويضات','تسويات','تحويلات'],data.byAccount.map(a=>`<tr><td>${esc(a.name)}</td><td>${egp(a.totals.expenses)}</td><td>${egp(a.totals.income)}</td><td>${egp(a.totals.adjustments)}</td><td>${egp(a.totals.payouts)}</td></tr>`))}</div></section>`:'')+
 (data.months.length?`<section class="card"><div class="card-body"><h3 class="card-title">حسب الشهر</h3>${table(['الشهر',...data.categories.map(c=>esc(c.label))],data.months.map(m=>`<tr><td>${esc(m.month)}</td>${keys.map(k=>`<td>${m[k]===undefined?'—':egp(m[k])}</td>`).join('')}</tr>`))}</div></section>`:'')+
 `<section class="card"><div class="card-body"><h3 class="card-title">كل الحركات</h3>${data.lines.length?table(['التاريخ','النوع','الوصف','الحالة','المبلغ','المنتجات'],data.lines.map(l=>`<tr><td>${esc(dateTime(l.date))}</td><td>${esc(l.category)}</td><td><bdi dir="ltr">${esc(l.description)}</bdi></td><td>${esc({DEFERRED:'مؤجّل',RELEASED:'مصروف',DEFERRED_RELEASED:'مؤجّل ثم صُرف'}[l.status]||l.status)}</td><td>${egp(l.total)}</td><td>${l.skus.length?l.skus.map(s=>`<bdi dir="ltr">${esc(s.sku||s.asin)}</bdi>`).join('، '):'—'}</td></tr>`)):'<p class="text-secondary">لا توجد حركات</p>'}</div></section>`+
 `<p class="order-data-note">المصدر: Finances API مباشرة. ${data.coverage.map(c=>`${esc(c.name)}: البيانات من ${c.first_posted?esc(String(c.first_posted).slice(0,10)):'—'}، آخر تحديث ${c.last_success?esc(dateTime(c.last_success)):'لم يتم'}${c.error?' · '+esc(c.error):''}`).join(' · ')}. الفترات الأقدم موجودة في «الأرباح والتكاليف» من تقارير التسوية. الإعلانات هنا إجمالي الحساب؛ توزيعها على المنتجات يحتاج Amazon Ads API.</p>`;
}
export async function amazonExpensesPage(root){
 const data=await api('/api/amazon-expenses?'+new URLSearchParams({from:state.from,to:state.to}));
 if(root.isConnected)root.innerHTML=expensesView(data);
}
