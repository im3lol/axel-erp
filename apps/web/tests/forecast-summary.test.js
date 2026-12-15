import {test,after} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
const dom=new JSDOM('<main></main>',{url:'https://forecast.test/#forecast'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location});after(()=>dom.window.close());
const {state}=await import('../src/core.js'),{forecastSummary}=await import('../src/components/forecast-summary.js'),{valueLabel}=await import('../src/components/display-labels.js');
test('forecast shows partial-data caveat and opens exact scoped waiting rows and forecast arithmetic',()=>{
 state.workspace={id:'w'};state.account={id:'a'};
 const summary={from:'2026-11-01',to:'2026-11-15',projection:{stages:[{stage:'shipped',lines:2,sales:100,cost:20,margin:80},{stage:'waiting',lines:3,sales:null,cost:30,margin:null}],knownSubtotal:50,missingContributions:1}};
 const root=document.querySelector('main');root.innerHTML=forecastSummary(summary);assert.match(root.textContent,/غير مكتمل/);assert.match(root.textContent,/ليس صافي ربح نهائي/);assert.equal(root.querySelectorAll('section').length,3);
 const links=[...root.querySelectorAll('a')],waiting=new URLSearchParams(links[1].hash.split('?')[1]);assert.equal(waiting.get('account'),'a');assert.equal(waiting.get('workspace'),'w');assert.deepEqual(JSON.parse(waiting.get('filters')).rules,[{field:'date',op:'between',value:'2026-11-01',to:'2026-11-15'},{field:'shippingState',op:'ne',value:'shipped'}]);
 const detail=new URLSearchParams(links[2].hash.split('?')[1]);assert.equal(detail.get('report'),'forecast');assert.equal(detail.get('metric'),'Net Profit');assert.equal(detail.get('from'),'2026-11-01');assert.equal(valueLabel('shippingState','unshipped'),'بانتظار الشحن');
 assert.equal(forecastSummary({...summary,explanation:{}}),'','detail pages do not repeat unrelated stage summaries');
});
