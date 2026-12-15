import {test} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const env=new JSDOM('',{url:'https://axel.test'});globalThis.localStorage=env.window.localStorage;
const {financialReadiness}=await import('../src/components/financial-readiness.js');
test('incomplete profit names blockers and distinguishes known subtotal from certified profit',()=>{
 const data={metrics:{profit:null},missingCosts:2,missingSales:11,fees:[{complete:false}],financial:{knownContribution:1234.5,reasons:['إسناد غير محسوم <test>']}};
 const html=financialReadiness(data,'#data-quality?account=one','#report-details?account=one'),dom=new JSDOM(html);
 assert.match(dom.window.document.body.textContent,/1,234.5/);assert.match(dom.window.document.body.textContent,/ليس صافي ربح/);assert.match(dom.window.document.body.textContent,/11 بند/);assert.equal(dom.window.document.querySelector('test'),null);
 assert.equal(dom.window.document.querySelector('a').getAttribute('href'),'#data-quality?account=one');assert.equal(financialReadiness({...data,metrics:{profit:0}},'#quality','#detail'),'');
 dom.window.close();env.window.close();
});
