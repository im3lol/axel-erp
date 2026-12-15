const {test}=require('node:test'),assert=require('node:assert/strict');
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Isolated _test database required');
process.env.KEYS_DIR='/tmp/stale-reads-keys';
const db=require('../src/database/client'),store=require('../src/repositories/data.repository'),config=require('../src/config');
test('page reads reuse the previous calculation while sync data changes, never after a change made here',async t=>{
 await require('../src/database/migrate').migrate();t.after(()=>db.close());
 const first=await store.derived();
 // Change made by another process (a sync worker): this process did not write.
 const id=await store.accountIdentity('Axel');
 await db.query('INSERT INTO rows(kind,ukey,data,workspace_id,account_id) VALUES($1,$2,$3,$4,$5)',['product','stale-1',JSON.stringify({account:'Axel',sku:'STALE-1',asin:'B0STALE1',cost:5}),config.defaultWorkspaceId,id.account_id]);db.writes.at=0;
 assert.equal(await store.readStale(()=>store.derived()),first,'a page read gets the finished calculation instantly');
 const fresh=await store.derived();
 assert.notEqual(fresh,first,'background/fresh reads always calculate the new revision');
 assert.equal(await store.readStale(()=>store.derived()),fresh,'once built, page reads get the new calculation');
 // A change made in this process (a user saving something) disables reuse.
 await store.insertRow('product',{account:'Axel',sku:'STALE-2',asin:'B0STALE2',cost:6},config.defaultWorkspaceId);
 const afterOwnWrite=await store.readStale(()=>store.derived());
 assert.notEqual(afterOwnWrite,fresh,'after a local change the page sees its result');
});
