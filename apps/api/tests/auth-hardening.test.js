const {test,after}=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const db=require('../src/database/client');
const auth=require('../src/modules/auth/service');
const workspaces=require('../src/modules/workspaces/repository');
const {createLimiter}=require('../src/services/rate-limit');
const {createServer}=require('../src/server');
after(()=>db.close());

const PASSWORD='Correct-horse-1!';
const salt=crypto.randomBytes(16).toString('hex');
const owner={id:1,username:'owner',name:'Owner',role:'owner',active:1,can_dashboard:1,password_changed_at:Date.now(),salt,hash:crypto.scryptSync(PASSWORD,salt,64).toString('hex')};
let pending=0;
// No PostgreSQL in this test: answer only the statements sign-in and registration issue.
db.query=async(text,values=[])=>{
 if(/FROM users WHERE lower\(username\)=\$1 AND active=1/.test(text))return {rows:values[0]==='owner'?[owner]:[],rowCount:values[0]==='owner'?1:0};
 if(/count\(\*\) n FROM users WHERE active=0/.test(text))return {rows:[{n:pending}],rowCount:1};
 if(/role='owner'/.test(text))return {rows:[{}],rowCount:1};
 if(/^INSERT INTO users/.test(text))return {rows:[{id:100}],rowCount:1};
 return {rows:[],rowCount:0};
};
db.transaction=async fn=>fn();
const req=(ip,edge='lan')=>({headers:{'x-axel-client':ip,'x-axel-edge':edge},socket:{}});
const status=async promise=>{try{await promise;return 200;}catch(error){return error.status;}};

test('limiter blocks at the limit, releases after the block and stays bounded',()=>{
 let now=0;const limiter=createLimiter({limit:3,windowMs:1000,blockMs:5000,maxKeys:50,now:()=>now});
 for(let i=0;i<2;i++)limiter.hit('a');assert.equal(limiter.blocked('a'),0);
 limiter.hit('a');assert.equal(limiter.blocked('a'),5);
 now=4000;assert.ok(limiter.blocked('a')>0,'block outlives the counting window');
 now=5001;assert.equal(limiter.blocked('a'),0);
 for(let i=0;i<500;i++)limiter.hit('k'+i);assert.ok(limiter.size()<=50);
});

test('wrong passwords from one address do not lock the owner out elsewhere',async()=>{
 for(let i=0;i<5;i++)assert.equal(await status(auth.login('owner','wrong-password!',req('10.0.0.1'))),401);
 assert.equal(await status(auth.login('owner',PASSWORD,req('10.0.0.1'))),429);
 const ok=await auth.login('owner',PASSWORD,req('10.0.0.2'));assert.equal(ok.user.username,'owner');
});

test('one address spraying many names is blocked',async()=>{
 for(let i=0;i<20;i++)assert.equal(await status(auth.login('user'+i,'wrong-password!',req('10.0.1.1'))),401);
 assert.equal(await status(auth.login('owner',PASSWORD,req('10.0.1.1'))),429);
});

test('distributed internet guessing blocks the name publicly but never on the LAN',async()=>{
 for(let i=0;i<30;i++)assert.equal(await status(auth.login('owner','wrong-password!',req('203.0.113.'+i,'public'))),401);
 assert.equal(await status(auth.login('owner',PASSWORD,req('198.51.100.7','public'))),429);
 assert.ok((await auth.login('owner',PASSWORD,req('10.0.2.1'))).user);
});

test('unknown names fail like wrong passwords',async()=>{
 assert.equal(await status(auth.login('nobody','whatever-pass!',req('10.0.3.1'))),401);
});

test('registration is limited per address and by pending accounts',async()=>{
 const body=i=>({username:'new'+i,password:'Another-pass-1!'});
 pending=0;
 for(let i=0;i<5;i++)assert.equal((await auth.register(body(i),false,req('10.0.4.1'))).pendingApproval,true);
 assert.equal(await status(auth.register(body(9),false,req('10.0.4.1'))),429);
 pending=auth.MAX_PENDING_USERS;
 assert.equal(await status(auth.register(body(10),false,req('10.0.4.2'))),429);
 pending=0;
});

test('server rejects oversized public bodies, bad origins and malformed paths',async()=>{
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  let res=await fetch(base+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'x',password:'y'.repeat(70*1024)})});
  assert.equal(res.status,413);
  res=await fetch(base+'/api/login',{method:'POST',headers:{origin:'null'},body:'{}'});
  assert.equal(res.status,403);
  const realUser=auth.currentUser,realResolve=workspaces.resolve;
  auth.currentUser=async()=>({id:1,role:'owner',pending:null});workspaces.resolve=async()=>({});
  try{res=await fetch(base+'/api/notifications/%E0%A4%A/target');assert.equal(res.status,400);}
  finally{auth.currentUser=realUser;workspaces.resolve=realResolve;}
 }finally{server.close();}
});
