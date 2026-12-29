import {esc,fmt} from '../core.js';
const MONTHS=['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
export const monthName=m=>MONTHS[+m.slice(5,7)-1];
export const monthTitle=m=>monthName(m)+' '+m.slice(0,4);
// Change against the comparison value, in percent; null when either side is unknown or the base is zero.
export function change(value,base){if(value==null||base==null||base===0)return null;return (value-base)/Math.abs(base)*100;}
const short=v=>Math.abs(v)>=1e6?(Math.round(v/1e5)/10)+'M':Math.abs(v)>=1e3?Math.round(v/1e3)+'K':String(Math.round(v));
// Axis top: 1, 2 or 5 × 10^k, so that at most 5 steps cover the highest bar.
export function niceMax(max){if(!(max>0))return {top:1,step:1};const p=10**Math.floor(Math.log10(max/5));const step=[1,2,5,10].map(x=>x*p).find(s=>Math.ceil(max/s)<=5);return {top:Math.ceil(max/step)*step,step};}
const money=v=>v==null?'<span class="text-warning">غير مكتمل</span>':`<bdi dir="ltr">${fmt(v)}</bdi>`;
function badge(pct){if(pct==null)return '';const up=pct>=0;return `<span class="mns-badge ${up?'up':'down'}">${up?'▲':'▼'} ${Math.abs(pct).toFixed(1)}%</span>`;}
function chart(months,key){
 const W=700,H=300,L=48,B=30,T=28,plot=H-B-T,vals=months.map(m=>m.byAccount?.[key]??null),{top,step}=niceMax(Math.max(0,...vals.filter(v=>v!=null)));
 const slot=(W-L)/Math.max(months.length,1),bw=slot*0.55,y=v=>T+plot-(v/top)*plot,lastFull=months.map(m=>m.partial).lastIndexOf(false);
 let svg=`<defs><pattern id="mns-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" class="mns-hatch-bg"/><line x1="0" y1="0" x2="0" y2="8" class="mns-hatch-line"/></pattern></defs>`;
 for(let v=0;v<=top+1e-9;v+=step)svg+=`<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="mns-grid"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" class="mns-axis">${v===0?'0':short(v)}</text>`;
 months.forEach((m,i)=>{
  const v=vals[i],x=L+slot*i+(slot-bw)/2,cx=x+bw/2;
  if(v!=null&&v>0)svg+=`<rect x="${x}" y="${y(v)}" width="${bw}" height="${T+plot-y(v)}" rx="3" class="mns-bar${m.partial?' partial':''}"><title>${esc(monthTitle(m.month))}: ${fmt(v)}</title></rect>`;
  if(v!=null&&(i===lastFull||m.partial))svg+=`<text x="${cx}" y="${y(Math.max(v,0))-8}" text-anchor="middle" class="mns-value">${short(v)}</text>`;
  svg+=`<text x="${cx}" y="${H-8}" text-anchor="middle" class="mns-axis">${esc(monthName(m.month))}</text>`;
 });
 return `<svg class="mns-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="صافي المبيعات شهرياً">${svg}</svg>`;
}
function body(data,key){
 const s=data.soFar,f=data.lastFull,cur=s?.byAccount?.[key]??null,curPrev=s?.prevByAccount?.[key]??null;
 const stat=(title,value,pct,note)=>`<div class="mns-stat"><div class="mns-stat-title">${title}</div><div class="mns-stat-value">${money(value)} ${badge(pct)}</div><div class="mns-stat-note">${note}</div></div>`;
 const first=data.months[0]?.month;
 return `<div class="mns-stats">
  ${s?stat(esc(monthTitle(s.from.slice(0,7)))+' حتى يوم '+(+s.to.slice(8,10)),cur,change(cur,curPrev),'مقابل '+money(curPrev)+' في نفس الأيام من '+esc(monthName(s.prevFrom.slice(0,7)))):''}
  ${f?stat('آخر شهر كامل: '+esc(monthTitle(f.month)),f.byAccount?.[key]??null,change(f.byAccount?.[key]??null,f.prevByAccount?.[key]??null),f.prevMonth?'مقابل '+money(f.prevByAccount?.[key]??null)+' في '+esc(monthName(f.prevMonth)):''):''}
 </div>
 ${chart(data.months,key)}
 <p class="mns-foot">${first?'الشهور بتبدأ من أول شهر بياناته كاملة ('+esc(monthTitle(first))+'). ':''}العمود المخطط هو الشهر الحالي، لسه ماخلصش.</p>
 <details class="mns-table"><summary>عرض الأرقام كجدول</summary><table class="table table-sm"><thead><tr><th>الشهر</th><th>صافي المبيعات (ج.م)</th></tr></thead><tbody>${data.months.map(m=>`<tr><td>${esc(monthTitle(m.month))}${m.partial?' <small>(حتى يوم '+(+s.to.slice(8,10))+')</small>':''}</td><td>${money(m.byAccount?.[key]??null)}</td></tr>`).join('')}</tbody></table></details>`;
}
// The card: title, account switch (total or one account) and the PDF report link of the selected period.
export function monthlyNetSales(root,data,{reportHref=''}={}){
 if(!data||!data.months?.length){root.innerHTML='';return;}
 const accounts=(data.accounts||[]).filter(a=>a==='Axel'||a==='Novena');
 root.innerHTML=`<section class="card mns-card"><div class="card-body">
  <div class="mns-head"><h2 class="card-title">صافي المبيعات شهرياً</h2><div class="mns-tools">${accounts.length>1?`<select class="form-select form-select-sm" data-mns-account aria-label="الحساب"><option value="total">الإجمالي</option>${accounts.map(a=>`<option value="${esc(a)}">${esc(a)}</option>`).join('')}</select>`:''}${reportHref?`<a class="btn btn-primary btn-sm" href="${esc(reportHref)}">تقرير PDF للفترة</a>`:''}</div></div>
  <div data-mns-body>${body(data,'total')}</div></div></section>`;
 const select=root.querySelector('[data-mns-account]');
 if(select)select.onchange=()=>{root.querySelector('[data-mns-body]').innerHTML=body(data,select.value);};
}
