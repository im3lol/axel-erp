process.env.DATABASE_NAME='axel_amazon_test';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {once}=require('node:events');

test('full Amazon ingestion, durable report reuse, polling and same-SKU seller isolation',{timeout:30000},async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'axel-sync-'));
  const jobs=new Map();
  const created=[];
  let documentThrottled=false;
  let shipmentContinuations=0;
  let shipmentRetried=false;
  const date=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const server=http.createServer(async(req,res)=>{
    let text='';for await(const chunk of req)text+=chunk;
    const account=req.headers['x-amz-access-token'] || '';
    res.setHeader('Content-Type','application/json');
    if(req.url==='/token')return res.end(JSON.stringify({access_token:new URLSearchParams(text).get('client_id')}));
    if(req.url.startsWith('/fba/inventory/'))return res.end(JSON.stringify({payload:{inventorySummaries:[{sellerSku:'SAME',fnSku:'FN',asin:'ASIN',productName:account,inventoryDetails:{fulfillableQuantity:account==='Axel'?2:3}}]}}));
    if(req.url.startsWith('/fba/inbound/v0/shipments?'))return res.end(JSON.stringify({payload:{ShipmentData:[{ShipmentId:'SHIP',ShipmentName:'Inbound',ShipmentStatus:'CLOSED'}]}}));
    if(req.url==='/fba/inbound/v0/shipments/SHIP/items'){
      if(!shipmentRetried){shipmentRetried=true;res.writeHead(503);return res.end(JSON.stringify({errors:[{message:'Temporary test outage'}]}));}
      return res.end(JSON.stringify({payload:{ItemData:[{SellerSKU:'SAME',QuantityShipped:10,QuantityReceived:8}],NextToken:'continuation-'+account}}));
    }
    if(req.url.startsWith('/fba/inbound/v0/shipmentItems?')){
      const query=new URL(req.url,'http://test').searchParams;
      assert.equal(query.get('QueryType'),'NEXT_TOKEN');
      assert.equal(query.get('NextToken'),'continuation-'+account);
      shipmentContinuations++;
      return res.end(JSON.stringify({payload:{ItemData:[{SellerSKU:'SECOND',QuantityShipped:1,QuantityReceived:1}]}}));
    }
    if(req.method==='POST'&&req.url==='/reports/2021-06-30/reports'){
      const body=JSON.parse(text),id=String(jobs.size+1);jobs.set(id,{...body,account});created.push({...body,account});return res.end(JSON.stringify({reportId:id}));
    }
    if(req.url.startsWith('/reports/2021-06-30/reports?'))return res.end(JSON.stringify({reports:[]}));
    if(req.url.startsWith('/reports/2021-06-30/reports/'))return res.end(JSON.stringify({processingStatus:'DONE',reportDocumentId:req.url.split('/').pop()}));
    if(req.url.startsWith('/reports/2021-06-30/documents/')){
      if(!documentThrottled){documentThrottled=true;res.writeHead(429,{'x-amzn-RateLimit-Limit':'0.0167'});return res.end(JSON.stringify({errors:[{message:'Test quota'}]}));}
      return res.end(JSON.stringify({url:`http://127.0.0.1:${server.address().port}/download/`+req.url.split('/').pop()}));
    }
    if(req.url.startsWith('/download/')){
      res.setHeader('Content-Type','text/plain; charset=utf-8');
      const job=jobs.get(req.url.split('/').pop());
      const type=job.reportType;
      if(type.includes('ALL_ORDERS'))return res.end(`amazon-order-id\tpurchase-date\tlast-updated-date\torder-status\tsku\tasin\tquantity\titem-price\nORDER\t${date}\t${date}\tShipped\tSAME\tASIN\t1\t50`);
      if(type==='GET_MERCHANT_LISTINGS_ALL_DATA')return res.end('seller-sku\tprice\tasin1\titem-name\nSAME\t50\tASIN\tProduct');
      if(type==='GET_FBA_FULFILLMENT_CUSTOMER_RETURNS_DATA')return res.end(`return-date\torder-id\tsku\tasin\tdetailed-disposition\tquantity\n${date}\tORDER\tSAME\tASIN\tSELLABLE\t1`);
      if(type==='GET_FBA_REIMBURSEMENTS_DATA')return res.end(`reimbursement-id\tapproval-date\tsku\tasin\tamount-total\tquantity-reimbursed-total\nR1\t${date}\tSAME\tASIN\t10\t1`);
      if(type==='GET_FBA_FULFILLMENT_REMOVAL_ORDER_DETAIL_DATA')return res.end(`request-date\torder-id\tsku\tdisposed-quantity\n${date}\tREMOVE\tSAME\t1`);
      if(type==='GET_LEDGER_DETAIL_VIEW_DATA')return res.end(`date and time\tfnsku\tmsku\tevent type\treference id\tquantity\n${date}\tFN\tSAME\tShipments\tORDER\t-1`);
      return res.end('');
    }
    res.writeHead(404);res.end('{}');
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url=`http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env,{KEYS_DIR:path.join(root,'keys'),BACKUP_DIR:path.join(root,'backups'),AMAZON_KEYS:path.join(root,'missing.json'),GOOGLE_KEY:path.join(root,'missing-google.json'),AMAZON_HISTORY_FROM:new Date(Date.now()-2*86400000).toISOString().slice(0,10),LWA_ENDPOINT:url+'/token',SPAPI_ENDPOINT:url,SPAPI_POLL_MS:'1',SPAPI_THROTTLE_SCALE:'0.001'});
  const store=require('../src/repositories/data.repository');
  await fs.mkdir(path.join(root,'keys'),{recursive:true});
  await require('../src/database/migrate').migrate();
  t.after(async()=>{await store.db.close();await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});});
  await require('../src/repositories/settings.repository').set('amazon',Object.fromEntries(['Axel','Novena'].map(name=>[name,{name,clientId:name,clientSecret:'test-secret',refreshToken:'test-refresh'}])));
  const amazon=require('../src/integrations/amazon');
  await amazon.syncAll('Test');
  assert.equal((await amazon.status()).running,false);
  assert.equal(documentThrottled,true);
  assert.equal(shipmentRetried,true);
  assert.ok((await amazon.status()).log.every(l=>l.ok),JSON.stringify((await amazon.status()).log.filter(l=>!l.ok)));
  for(const kind of ['orders','returns','reimbursements','removals','ledger','fbastock','listing','shipment']){
    const counts=(await store.db.prepare('SELECT account,COUNT(*) n FROM account_records WHERE kind=? GROUP BY account ORDER BY account').all(kind));
    const expected=kind==='shipment'?2:1;
    assert.deepEqual(counts.map(r=>[r.account,r.n]),[['Axel',expected],['Novena',expected]],kind);
  }
  assert.deepEqual((await store.derived()).inventory.map(r=>[r.account,r.stock]).sort((a,b)=>a[0].localeCompare(b[0])),[['Axel',2],['Novena',3]]);
  const before=(await store.db.prepare('SELECT COUNT(*) n FROM notifications').get()).n;
  await amazon.syncRecent();
  assert.equal((await store.db.prepare('SELECT COUNT(*) n FROM notifications').get()).n,before,'unchanged polling must stay quiet');
  assert.ok((await store.getNotes('poll')).get('Axel|success'));
  const orderRequests=created.filter(r=>r.reportType==='GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL').length;
  await amazon.syncAll('Test again');
  assert.equal(created.filter(r=>r.reportType==='GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL').length,orderRequests,'completed history spans must not be requested again');
  assert.equal((await store.db.prepare('SELECT COUNT(*) n FROM rows WHERE kind=?').get('orders')).n,2);
  assert.equal((await store.db.prepare('SELECT COUNT(*) n FROM account_summaries').get()).n,2);
  assert.equal((await store.db.prepare('SELECT 1 AS ok').get()).ok,1);
  await amazon.syncRecent('Event test',{accounts:['Axel'],strict:true});
  await assert.rejects(amazon.syncRecent('Invalid event account',{accounts:['Unknown'],strict:true}),/credentials/);
  assert.equal(shipmentContinuations,2,'both accounts follow continuation, then reuse completed closed-shipment checkpoints');
});

