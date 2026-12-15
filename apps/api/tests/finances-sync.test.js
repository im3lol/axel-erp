const {test}=require('node:test'),assert=require('node:assert/strict');
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Isolated test database required');
process.env.KEYS_DIR='/tmp/finances-sync-keys';
const db=require('../src/database/client'),finances=require('../src/integrations/finances-sync');
const egp=v=>({currencyAmount:v,currencyCode:'EGP'});
const tx=(id,over={})=>({transactionId:id,transactionType:'Shipment',transactionStatus:'DEFERRED',description:'Order Payment',postedDate:'2026-11-14T10:00:00Z',totalAmount:egp(790),marketplaceDetails:{marketplaceId:'ARBP9OOSHTCHU'},
 relatedIdentifiers:[{relatedIdentifierName:'ORDER_ID',relatedIdentifierValue:'FO-1'}],breakdowns:[{breakdownType:'Sales',breakdownAmount:egp(1000)},{breakdownType:'Expenses',breakdownAmount:egp(-210),breakdowns:[{breakdownType:'Commission',breakdownAmount:egp(-210)}]}],...over});
const reply=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
test('pages, checkpoint, status updates, release replacement and failures',{timeout:60000},async t=>{
 await require('../src/database/migrate').migrate();t.after(()=>db.close());
 const account=(await db.query('SELECT id,name,marketplace,workspace_id FROM amazon_accounts ORDER BY name LIMIT 1')).rows[0];
 const urls=[];let pages=[];const request=async url=>{urls.push(url);return pages.shift();};
 // next_run_at defaults to the database clock, so simulated time starts after it.
 let now=Date.now()+60000;const iso=ms=>encodeURIComponent(new Date(ms).toISOString().slice(0,16));
 pages=[reply({payload:{transactions:[tx('T1')],nextToken:'P2'}}),reply({payload:{transactions:[tx('T2',{transactionId:'T2',totalAmount:egp(5),breakdowns:[]}),{transactionId:'BAD'}]}})];
 let r=await finances.step(account,request,now);
 assert.equal(r.complete,false);assert.ok(urls[0].includes('postedAfter='+iso(now-30*86400000)),urls[0]);assert.match(urls[0],/marketplaceId=ARBP9OOSHTCHU/);
 assert.equal((await finances.step(account,request,now+1000)).skipped,true,'waits between pages');
 r=await finances.step(account,request,now+3000);
 assert.equal(r.complete,true);assert.equal(r.received,2);assert.equal(r.invalid,1);assert.match(urls[1],/nextToken=P2/);
 let state=(await db.query('SELECT * FROM amazon_finance_sync WHERE account_id=$1',[account.id])).rows[0];
 assert.equal(state.status,'review');assert.ok(state.last_full_at);
 let saved=await finances.forOrder(account.id,'FO-1');assert.deepEqual(saved.map(s=>[s.transactionId,s.status,s.total]),[['T1','DEFERRED',790],['T2','DEFERRED',5]]);
 // Next run: incremental window from the cursor with one hour of overlap; status change is stored.
 const cursor=now+3000-180000;now+=16*60000;pages=[reply({payload:{transactions:[tx('T1',{transactionStatus:'RELEASED'})]}})];
 r=await finances.step(account,request,now);assert.equal(r.changed,1);
 assert.ok(urls[2].includes('postedAfter='+iso(cursor-3600000)),urls[2]);
 saved=await finances.forOrder(account.id,'FO-1');assert.equal(saved.find(s=>s.transactionId==='T1').status,'RELEASED');
 // Missing role: the failure is recorded and retried later, nothing is written.
 now+=16*60000;pages=[reply({errors:[{code:'Unauthorized'}]},403)];
 r=await finances.step(account,request,now);assert.match(r.error,/Finance and Accounting/);
 state=(await db.query('SELECT status,next_run_at FROM amazon_finance_sync WHERE account_id=$1',[account.id])).rows[0];
 assert.equal(state.status,'failed');assert.ok(Date.parse(state.next_run_at)>=now+15*60000);
 assert.equal((await db.query("SELECT count(*)::int n FROM notifications WHERE kind='sync-error' AND title LIKE '%المعاملات المالية%'")).rows[0].n,1);
 // ---- One-time history: 30-day windows walking back to 180 days, resumable pages, then done.
 const full=Date.parse((await db.query('SELECT last_full_at FROM amazon_finance_sync WHERE account_id=$1',[account.id])).rows[0].last_full_at);
 const windows=[];let calls=0,h;
 const historyRequest=async url=>{calls++;const p=new URL('http://x'+url).searchParams;windows.push([p.get('postedAfter'),p.get('postedBefore'),p.get('nextToken')]);
  // The first window has two pages; the old transaction proves history rows are stored.
  if(calls===1)return reply({payload:{transactions:[tx('OLD',{postedDate:new Date(full-40*86400000).toISOString()})],nextToken:'H2'}});
  return reply({payload:{transactions:[]}});};
 let clock=now+20*60000;
 for(let i=0;i<20&&!h?.done;i++){h=await finances.historyStep(account,historyRequest,clock);clock+=3000;}
 assert.equal(h.done,true);
 assert.equal(windows[0][1],new Date(full-30*86400000).toISOString(),'history starts where live coverage starts');
 assert.equal(windows[1][2],'H2','second page of the same window');
 assert.equal(windows[2][1],windows[0][0],'next window ends where the previous began');
 const target=Date.parse((await db.query('SELECT history_target FROM amazon_finance_sync WHERE account_id=$1',[account.id])).rows[0].history_target);
 assert.equal(windows.at(-1)[0],new Date(target).toISOString());
 assert.ok(windows.every(([a,b])=>Date.parse(b)-Date.parse(a)<=30*86400000));
 assert.equal((await db.query("SELECT count(*)::int n FROM amazon_finance_transactions WHERE transaction_id='OLD'")).rows[0].n,1);
 assert.equal((await finances.historyStep(account,historyRequest,clock)).skipped,true,'finished history does not run again');
});
