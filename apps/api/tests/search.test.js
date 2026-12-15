const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const db=require('../src/database/client');
const store=require('../src/repositories/data.repository');
after(()=>db.close());
const d={
 orders:[{account:'Axel',orderId:'408-5647827-6697167',sku:'S1',asin:'B01',date:'2026-11-01',status:'Shipped',name:'Brush'},{account:'Axel',orderId:'408-5647827-6697167',sku:'S2',date:'2026-11-01'},{account:'Novena',orderId:'171-0000000-1111111',sku:'N1',date:'2026-10-01',name:'فرشاة'}],
 inventory:[{account:'Axel',sku:'S1',asin:'B01',name:'Electric Brush',stock:4},{account:'Axel',sku:'S1',duplicate:'مكرر'},{account:'Novena',sku:'N1',name:'فرشاة أسنان كهربائية',stock:2}],
 shipments:[{account:'Axel',po:'FBA19XYZ',sku:'S1',date:'2026-09-01',deliveryState:'اتسلم بالكامل'}],
 returns:[],reimbursements:[{account:'Axel',reimbursementId:'9277108782',reason:'CustomerReturn',amount:2841.9,date:'2026-10-01'}],
};
const original=store.derived;store.derived=async()=>d;after(()=>{store.derived=original;});
const routes=require('../src/modules/search/routes');
const scope={names:['Axel','Novena'],workspace:{id:'w'},accounts:[{id:'a',name:'Axel'},{id:'n',name:'Novena'}]};
const search=q=>routes['GET /api/search']({scope,query:new URLSearchParams({q})});
test('one search box finds orders, products, shipments and reimbursements with links that open them',async()=>{
 const r=await search('408-5647827');
 assert.deepEqual(r.groups.map(g=>g.key),['orders']);assert.equal(r.groups[0].items.length,1,'one result per order, not per line');
 assert.match(r.groups[0].items[0].href,/^#order\?workspace=w&orderId=408-5647827-6697167&account=a$/);
 const sku=await search('s1');assert.deepEqual(sku.groups.map(g=>g.key),['orders','products','shipments']);assert.equal(sku.groups[1].items.length,1);
 assert.match(sku.groups[1].items[0].href,/^#product\?workspace=w&sku=S1&account=a$/);
 assert.equal((await search('fba19')).groups[0].key,'shipments');
 assert.equal((await search('9277108782')).groups[0].key,'reimbursements');
 const arabic=await search('فرشاة');assert.equal(arabic.groups.find(g=>g.key==='products').items[0].title,'N1','Arabic product names are searchable');
 assert.match(arabic.groups[0].items[0].href,/account=n$/,'a result opens in its own account');
 assert.deepEqual((await search('x')).groups,[],'one character is not searched');
});
