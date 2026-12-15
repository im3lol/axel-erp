const {test}=require('node:test'),assert=require('node:assert/strict');
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Isolated test database required');
process.env.KEYS_DIR='/tmp/order-history-keys';
const db=require('../src/database/client'),store=require('../src/repositories/data.repository'),history=require('../src/repositories/order-history.repository'),{applyOrder}=require('../src/integrations/orders-store'),{KEY}=require('@axel/domain/src/importers');
test('report imports and Orders API updates both write the order timeline',{timeout:60000},async t=>{
 await require('../src/database/migrate').migrate();t.after(()=>db.close());
 const account=(await db.query('SELECT id,name,workspace_id FROM amazon_accounts ORDER BY name LIMIT 1')).rows[0];
 const raw={account:account.name,sku:'H',asin:'AH','amazon-order-id':'HIST-1','purchase-date':'2026-11-01T00:00:00Z','last-updated-date':'2026-11-01T00:00:00Z','order-status':'Pending','item-status':'Unshipped','sales-channel':'Amazon.eg',quantity:1,'item-price':100,currency:'EGP'};
 await store.ingest('orders',[raw],KEY.orders);
 await store.ingest('orders',[raw],KEY.orders);
 await store.ingest('orders',[{...raw,'order-status':'Shipped','item-status':'Shipped','last-updated-date':'2026-11-02T00:00:00Z'}],KEY.orders);
 let events=await history.list(account.id,'HIST-1');
 assert.deepEqual(events.map(e=>e.change_type),['created','updated'],'an unchanged re-import adds nothing');
 assert.deepEqual(store.parse(events[1].changes).map(c=>[c.field,c.before,c.after]),[['order-status','Pending','Shipped'],['item-status','Unshipped','Shipped']]);
 // A new Orders API line for another order: created event inside the caller's transaction.
 const line={...raw,'amazon-order-id':'HIST-2',sku:'H2','last-updated-date':'2026-11-03T00:00:00Z',_ordersApi:{orderItemId:'I-H2',quantityFulfilled:0,quantityUnfulfilled:1}};
 await db.transaction(()=>applyOrder({...account},[line]));
 await db.transaction(()=>applyOrder({...account},[{...line,'last-updated-date':'2026-11-04T00:00:00Z',_ordersApi:{...line._ordersApi,quantityFulfilled:1,quantityUnfulfilled:0}}]));
 events=await history.list(account.id,'HIST-2');
 assert.deepEqual(events.map(e=>[e.change_type,e.source]),[['created','Orders API'],['updated','Orders API']]);
 assert.deepEqual(store.parse(events[1].changes).map(c=>c.field),['_ordersApi.quantityFulfilled','_ordersApi.quantityUnfulfilled']);
});
