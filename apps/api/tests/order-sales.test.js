const {test}=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Requires isolated _test database');
process.env.KEYS_DIR='/tmp/order-sales-keys';process.env.SECURE_COOKIES='0';
const db=require('../src/database/client'),store=require('../src/repositories/data.repository');
test('sale recognition agrees across report, drilldown, analytics, filters, details and sync updates',{timeout:60000},async t=>{
 await require('../src/database/migrate').migrate();const server=require('../src/server').createServer();server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>server.close(r));await db.close();});
 let cookie='';const origin='http://127.0.0.1:'+server.address().port;
 async function call(path,body){const r=await fetch(origin+path,{method:body?'POST':'GET',headers:{cookie,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});assert.equal(r.status,200,await r.clone().text());if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return r.json();}
 await call('/api/register',{username:'salesowner',password:'Only-Test-Password!9',name:'Owner'});const ws=(await call('/api/workspaces')).workspaces[0],[a,b]=ws.accounts;
 const q='?workspace='+ws.id+'&account='+a.id,period='&from=2026-11-01&to=2026-11-12';
 await store.insertRow('product',{account:a.name,sku:'SKU',asin:'ASIN',cost:20,price:999,costKnown:true},ws.id);
 const row=(id,extra={})=>({account:a.name,sku:'SKU',asin:'ASIN','amazon-order-id':id,'purchase-date':'2026-11-01','last-updated-date':'2026-11-01','order-status':'Shipped','item-status':'Shipped','sales-channel':'Amazon.eg',quantity:2,'item-price':100,currency:'EGP',...extra});
 await store.ingest('orders',[row('SALE'),row('CANCEL',{'item-status':'Cancelled','item-price':''}),row('EXTERNAL',{'sales-channel':'Non-Amazon','item-price':''}),row('PENDING',{'order-status':'Pending','item-status':'Unshipped','item-price':''}),row('OTHER',{account:b.name,'item-price':999})],r=>r['amazon-order-id']);
 await store.ingest('removals',[{account:a.name,'order-id':'EXTERNAL',sku:'SKU','request-date':'2026-11-01','order-type':'Return','order-status':'Completed','shipped-quantity':2}],r=>r['order-id']);
 const report=await call('/api/dashboard'+q+period);assert.equal(report.rows.find(r=>r.metric==='Gross Sales').total,100);assert.equal(report.missingSales,0);
 const detail=await call('/api/views/report-details'+q+period+'&report=dashboard&metric=Gross%20Sales');assert.equal(detail.total,1);assert.equal(detail.rows[0].orderId,'SALE');assert.equal(detail.summary.explanation.reconciled,true);
 const list=await call('/api/views/orders'+q);assert.equal(list.total,4);assert.equal(list.rows.find(r=>r.orderId==='SALE').saleUnitPrice,50);assert.equal(list.rows.find(r=>r.orderId==='CANCEL').activityStatus,'ملغى');assert.equal(list.rows.find(r=>r.orderId==='EXTERNAL').salesTreatment,'non_amazon');
 assert.equal(list.analytics.cards.find(c=>c.label==='قيمة المبيعات المشحونة').value,100);
 for(const treatment of ['sale','pending','non_amazon','cancelled']){const filtered=await call('/api/views/orders'+q+'&filters='+encodeURIComponent(JSON.stringify({match:'all',rules:[{field:'salesTreatment',op:'eq',value:treatment}]})));assert.equal(filtered.total,1,treatment);}
 const excluded=await call('/api/orders/EXTERNAL'+q);assert.equal(excluded.summary.activeItemsValue,0);assert.equal(excluded.summary.excludedLineCount,1);assert.equal(excluded.items[0].itemPrice,null);assert.equal(excluded.items[0].salesTreatmentLabel,'مسحوبات');assert.equal(excluded.items[0].removalReference,'EXTERNAL');
 const linkedRemoval=await call('/api/views/removals'+q+'&filters='+encodeURIComponent(JSON.stringify({match:'all',rules:[{field:'recordId',op:'in',value:excluded.items[0].removalRecordIds.map(String)}]})));assert.equal(linkedRemoval.total,1);assert.equal(linkedRemoval.rows[0].orderId,'EXTERNAL');
 const removalPreset=list.filterMeta.presets.find(p=>p.label==='المسحوبات المرتبطة');assert.ok(removalPreset);const linkedOrders=await call('/api/views/orders'+q+'&filters='+encodeURIComponent(JSON.stringify(removalPreset.filters)));assert.equal(linkedOrders.total,1);assert.equal(linkedOrders.rows[0].orderId,'EXTERNAL');
 const cancelled=await call('/api/orders/CANCEL'+q);assert.equal(cancelled.summary.cancelledLineCount,1);assert.equal(cancelled.items[0].itemStatus,'Cancelled');
 await store.ingest('orders',[row('PENDING',{'last-updated-date':'2026-11-02','item-price':80})],r=>r['amazon-order-id']);
 assert.equal((await call('/api/dashboard'+q+period)).rows.find(r=>r.metric==='Gross Sales').total,180);
 await store.ingest('orders',[row('MISSING',{'item-price':''})],r=>r['amazon-order-id']);
 const missing=await call('/api/views/report-details'+q+period+'&report=dashboard&metric=Gross%20Sales');assert.equal(missing.summary.explanation.reported,null);assert.equal(missing.summary.explanation.missingRecords,1);
 const action=missing.summary.reviewActions.find(a=>a.key==='sales');assert.equal((await call('/api/views/orders?'+action.href.split('?')[1])).rows[0].orderId,'MISSING');
 await store.ingest('orders',[row('REVIEW',{'order-status':'NewStatus','item-status':''})],r=>r['amazon-order-id']);
 const review=await call('/api/views/report-details'+q+period+'&report=dashboard&metric=Gross%20Sales');assert.equal(review.summary.salesRecognitionIssues,1);assert.equal(review.rows.find(r=>r.orderId==='REVIEW').contribution,null);
 const reviewAction=review.summary.reviewActions.find(a=>a.key==='sales-state');assert.equal((await call('/api/views/orders?'+reviewAction.href.split('?')[1])).total,1);
});
