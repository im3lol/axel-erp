const {test}=require('node:test'),assert=require('node:assert/strict');
const logic=require('../src/logic');
test('payment lines are dated when Amazon first recorded them, and deferred lines are marked',()=>{
 const order={account:'Novena',sku:'S1',asin:'A1',ukey:'o','amazon-order-id':'402-2621279-9958752','purchase-date':'2026-10-30','order-status':'Shipped','item-status':'Shipped',quantity:1,'item-price':2198};
 const settled={account:'Novena',source:'settlement',type:'Order','order id':'402-2621279-9958752',sku:'S1','date/time':'2026-11-08T11:27:00+00:00','selling fees':'-325.74','fba fees':'-71.28','product sales':'2198',total:'1800.98','settlement start':'2026-11-01','settlement end':'2026-11-15'};
 const deferred={account:'Novena',source:'finances',type:'Order','order id':'402-3414276-2021952',sku:'S2','date/time':'2026-11-15T22:31:00.000Z','transaction status':'Deferred','selling fees':'-30','fba fees':'-27.93',total:'240'};
 const fbaDetail=new Map([['Novena|order|402-2621279-9958752|S1',{fba:-71.28,pick:-29.64,ship:0,cod:-41.64,posted:'2026-10-31T22:13:00.000Z'}]]);
 const d=logic.build({orders:[order],transactions:[settled,deferred],fbaDetail});
 const settledLine=d.payments.find(p=>p.t['order id']==='402-2621279-9958752'),deferredLine=d.payments.find(p=>p.t['order id']==='402-3414276-2021952');
 assert.equal(settledLine.fees.commission,325.74);assert.equal(Math.round(settledLine.fees.pickPack*100)/100,29.64);assert.equal(settledLine.category,'FBA Fees');
 assert.equal(settledLine.amazonAt,'2026-10-31T22:13:00.000Z','Amazon dates the line at its first recording, not at the settlement release (8 Nov)');
 assert.equal(settledLine.amazonDate,'2026-11-01','Amazon selects the period by Cairo days: 31 Oct 22:13 UTC is 1 Nov in Cairo');assert.equal(settledLine.released,true);
 assert.equal(deferredLine.released,false,'still deferred: listed with its status, as in Amazon\'s report');
 const expense=d.expenses.find(e=>e.orderId==='402-2621279-9958752');assert.equal(expense.date,'2026-11-01','the profit report dates fees the day Amazon recorded them (Cairo)');assert.equal(expense.saleDate,'2026-10-30');
});
test('a later shipment released in a settlement not imported yet is kept next to the settled first shipment',()=>{
 const order={account:'Novena',sku:'T7',asin:'A7',ukey:'o','amazon-order-id':'406-9253189-5453965','purchase-date':'2026-10-30','order-status':'Shipped','item-status':'Shipped',quantity:3,'item-price':7497};
 const first={account:'Novena',source:'settlement','settlement id':'S-OLD',type:'Order','order id':'406-9253189-5453965',sku:'T7','date/time':'2026-11-09T22:23:00+00:00','product sales':'2499','selling fees':'-341.86','fba fees':'-29.64',total:'2127.5'};
 const later={account:'Novena',source:'finances','settlement id':'S-NEW','transaction status':'Released',type:'Order','order id':'406-9253189-5453965',sku:'T7','date/time':'2026-11-11T00:10:00.000Z','product sales':'4998','selling fees':'-683.73','fba fees':'-59.28',total:'4254.99'};
 const deferredCopy={...later,'settlement id':'S-OLD','transaction status':'Deferred'};
 const d=logic.build({orders:[order],transactions:[first,later,deferredCopy]});
 const lines=d.payments.filter(p=>p.t['order id']==='406-9253189-5453965');
 assert.deepEqual(lines.map(p=>p.t.source+':'+(p.t['transaction status']||'')).sort(),['finances:Released','settlement:'].sort(),'the released later shipment is kept, the deferred copy gives way');
 assert.equal(Math.round(d.expenses.filter(e=>e.orderId==='406-9253189-5453965').reduce((n,e)=>n+e.amount,0)*100)/100,1114.51,'fees of both shipments');
});
