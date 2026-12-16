const {test}=require('node:test'),assert=require('node:assert/strict');
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Isolated test database required');process.env.KEYS_DIR='/tmp/manual-expenses-test';
const db=require('../src/database/client'),store=require('../src/repositories/data.repository'),{syncManualExpenses}=require('../src/services/manual-expenses');
const cents=x=>Math.round(x*100);
test('sheet manual expenses replace the previous sheet rows, split unassigned rows and keep hand-entered expenses',async t=>{
 await require('../src/database/migrate').migrate();t.after(()=>db.close());
 const [a,b]=(await db.query('SELECT id,name,workspace_id FROM amazon_accounts ORDER BY name')).rows,w=a.workspace_id;
 await store.insertRow('manual',{account:a.name,date:'2026-11-03',amount:500,description:'hand entered'},w);
 const manual=async()=>(await db.query("SELECT data FROM rows WHERE kind='manual' AND workspace_id=$1 ORDER BY id",[w])).rows.map(r=>store.parse(r.data));
 const first=await syncManualExpenses(w,{values:[['Date','Amount','Account','Description'],['2026-11-10',161061.38,'','rent'],['2026-11-11',100,a.name,'agency']]});
 assert.equal(first.lines,2);assert.equal(first.total,161161.38);assert.equal(first.byAccount[a.name],80630.69);assert.equal(first.byAccount[b.name],80530.69);
 assert.equal((await manual()).length,4,'hand row + split row x2 + one account row');
 const d=await store.derived([a.name]);assert.equal(cents(d.expenses.filter(e=>e.category==='Manual').reduce((n,e)=>n+e.amount,0)),cents(500+80530.69+100));
 await syncManualExpenses(w,{values:[['Date','Amount','Account'],['2026-11-12',50,b.name]]});
 const after=await manual();assert.equal(after.length,2,'the previous sheet rows are replaced');assert.ok(after.some(r=>r.description==='hand entered'));assert.ok(after.some(r=>r.amount===50&&r.account===b.name));
 await assert.rejects(syncManualExpenses(w,{values:[['Day','Amount']]}),/Date أو Amount/);assert.equal((await manual()).length,2,'a failed read changes nothing');
 assert.equal(await syncManualExpenses(w,{values:null}),null);
});
