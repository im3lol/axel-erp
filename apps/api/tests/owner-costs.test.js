const {test}=require('node:test'),assert=require('node:assert/strict'),{once}=require('node:events');
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Isolated test database required');
process.env.KEYS_DIR='/tmp/owner-costs-keys';process.env.AMAZON_KEYS='/tmp/absent-amazon.json';process.env.GOOGLE_KEY='/tmp/absent-google.json';process.env.SECURE_COOKIES='0';
const db=require('../src/database/client'),store=require('../src/repositories/data.repository');
test('only the owner changes product cost, price and opening quantity',{timeout:60000},async t=>{
 await require('../src/database/migrate').migrate();
 const server=require('../src/server').createServer();server.listen(0,'127.0.0.1');await once(server,'listening');t.after(async()=>{await new Promise(r=>server.close(r));await db.close();});
 const url='http://127.0.0.1:'+server.address().port;
 const client=()=>{let cookie='';return async(path,body,expected=200)=>{const res=await fetch(url+path,{method:body?'POST':'GET',headers:{Cookie:cookie,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});const text=await res.text();assert.equal(res.status,expected,path+' '+text);if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return text?JSON.parse(text):null;};};
 const owner=client(),member=client();
 await owner('/api/register',{username:'costowner',password:'Owner-Test-Pass!1'});
 const ws=(await owner('/api/workspaces')).workspaces[0],a=ws.accounts[0],q='?workspace='+ws.id+'&account='+a.id;
 await owner('/api/users'+q,{username:'costmember',password:'Member-Temp-Pass!1'});
 await member('/api/login',{username:'costmember',password:'Member-Temp-Pass!1'});
 await member('/api/password',{old:'Member-Temp-Pass!1',new:'Member-Real-Pass!2'});
 const product=await store.insertRow('product',{account:a.name,sku:'C1',cost:10,price:50,quantity:0},ws.id);
 const shipment=await store.insertRow('shipment',{account:a.name,sku:'C1',po:'P',shipped:5,received:0,date:'2026-11-01'},ws.id);
 for(const field of ['cost','price','start'])await member('/api/edit'+q,{view:'inventory',id:product,field,value:1},403);
 await member('/api/products'+q,{account:a.id,sku:'NEW',cost:5},403);
 // Operational edits stay open to members.
 await member('/api/edit'+q,{view:'shipments',id:shipment,field:'received',value:5});
 await member('/api/shipments'+q,{account:a.id,date:'2026-11-02',text:'C1,2'});
 await owner('/api/edit'+q,{view:'inventory',id:product,field:'cost',value:12});
 await owner('/api/products'+q,{account:a.id,sku:'NEW',cost:5});
 const cost=(await db.query("SELECT data->>'cost' AS cost FROM rows WHERE id=$1",[product])).rows[0].cost;
 assert.equal(Number(cost),12);
});
