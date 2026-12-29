import {test} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const env=new JSDOM('<div id="r"></div>',{url:'https://axel.test'});globalThis.localStorage=env.window.localStorage;
const {monthlyNetSales,change,niceMax}=await import('../src/components/monthly-net-sales.js');
const v=(t,a,n)=>({total:t,Axel:a,Novena:n});
const data={today:'2026-12-29',accounts:['Axel','Novena'],
 months:[{month:'2026-10',byAccount:v(3259485.78,1000,2259485.78),partial:false},{month:'2026-11',byAccount:v(3612174.37,1200,3610974.37),partial:false},{month:'2026-12',byAccount:v(2451746.89,900,2450846.89),partial:true}],
 soFar:{from:'2026-12-01',to:'2026-12-29',byAccount:v(2451746.89,900,2450846.89),prevFrom:'2026-11-01',prevTo:'2026-11-29',prevByAccount:v(3493258.59,1000,3492258.59)},
 lastFull:{month:'2026-11',byAccount:v(3612174.37,1200,3610974.37),prevMonth:'2026-10',prevByAccount:v(3259485.78,1000,2259485.78)}};
test('the card shows this month against the same days, the last full month against the one before, and one bar per month',()=>{
 const root=env.window.document.getElementById('r');monthlyNetSales(root,data,{reportHref:'#business-report?from=2026-12-01'});
 const text=root.textContent;
 assert.match(text,/ديسمبر 2026 حتى يوم 29/);assert.match(text,/آخر شهر كامل: نوفمبر 2026/);assert.match(text,/29.8%/);assert.match(text,/10.8%/);
 assert.match(text,/في نفس الأيام من نوفمبر/);assert.match(text,/في أكتوبر/);
 assert.equal(root.querySelectorAll('rect.mns-bar').length,3);assert.equal(root.querySelectorAll('rect.mns-bar.partial').length,1);
 assert.equal(root.querySelector('a.btn').getAttribute('href'),'#business-report?from=2026-12-01');
 const select=root.querySelector('[data-mns-account]');select.value='Axel';select.onchange();
 assert.match(root.textContent,/20.0%/);
});
test('change and axis helpers',()=>{
 assert.equal(change(110,100),10);assert.equal(change(null,100),null);assert.equal(change(5,0),null);
 assert.deepEqual(niceMax(3612174.37),{top:4000000,step:1000000});
});
