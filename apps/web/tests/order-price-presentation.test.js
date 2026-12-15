import{test,after}from'node:test';import assert from'node:assert/strict';import{JSDOM}from'jsdom';
const dom=new JSDOM('<main></main><div id="toast"></div>',{url:'https://pricing.test/#sales'});Object.assign(globalThis,{window:dom.window,document:dom.window.document,localStorage:dom.window.localStorage,location:dom.window.location});after(()=>dom.window.close());
const{state}=await import('../src/core.js'),{table}=await import('../src/pages/table.js');
for(const name of ['sales','orders'])test(name+': existing table preferences still expose a labelled estimate, not confirmed sales',async()=>{
 state.user={id:1,role:'owner'};state.workspace={id:'w',name:'AXEL',accounts:[{id:'a',name:'Axel'}]};state.account=state.workspace.accounts[0];location.hash='#'+name;
 localStorage.setItem('axel.list.v1:1:w:a:'+name,JSON.stringify({columns:['status','itemPrice']}));
 globalThis.fetch=async()=>({ok:true,json:async()=>({name,cols:[{k:'status',label:'حالة الطلب والدفع'},{k:'itemPrice',label:'مبلغ البيع المؤكد',t:'m'},{k:'estimatedItemPrice',label:'تقديري',t:'m'},{k:'priceReason',label:'توضيح السعر'}],rows:[{id:1,status:'Pending',itemPrice:null,estimatedItemPrice:250,priceReason:'تقدير من Amazon وليس مبلغ البيع النهائي'}],filterMeta:{columns:[],presets:[]},page:1,pageSize:50,total:1,baseTotal:1})});
 const root=document.querySelector('main');await table(root,name,{entry:false});const body=root.querySelector('tbody');assert.match(body.textContent,/بانتظار تأكيد الدفع/);assert.match(body.textContent,/المؤكد: غير متاح/);assert.match(body.textContent,/تقديري: 250/);assert.equal(body.querySelector('strong').title,'تقدير من Amazon وليس مبلغ البيع النهائي');
});
