const crypto=require('node:crypto');
const {promisify}=require('node:util');
const scrypt=promisify(crypto.scrypt);
const db=require('../../database/client');
const config=require('../../config');
const {fail}=require('../../services/http');
const {createLimiter,clientAddress,isPublicEdge}=require('../../services/rate-limit');
const PASSWORD_RULE='كلمة المرور 12 حرفًا على الأقل وتحتوي رمزًا خاصًا';
const validPassword=value=>typeof value==='string'&&value.length>=12&&value.length<=512&&/[^A-Za-z0-9]/.test(value);
const validUsername=value=>typeof value==='string'&&value.length<=254&&(/^[A-Za-z0-9._-]{3,32}$/.test(value)||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value));
function cookie(token,maxAge,req){
 const secure=config.cookieMode==='1'||(config.cookieMode==='auto'&&(req?.socket?.encrypted||req?.headers?.['x-forwarded-proto']==='https'));
 return `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure?'; Secure':''}`;
}
const publicUser=user=>({id:user.id,username:user.username,name:user.name,role:user.role,active:!!user.active,canDashboard:user.role==='owner'||!!user.can_dashboard,pending:!user.password_changed_at||Date.now()-user.password_changed_at>365*86400000?'password':null});
async function setPassword(id,password,selfChosen=true){const salt=crypto.randomBytes(16).toString('hex');const hash=(await scrypt(password,salt,64)).toString('hex');await db.query('UPDATE users SET salt=$1,hash=$2,password_changed_at=$3 WHERE id=$4',[salt,hash,selfChosen?Date.now():null,id]);}
async function checkPassword(user,password){const actual=await scrypt(String(password||''),user.salt,64);const expected=Buffer.from(user.hash,'hex');return actual.length===expected.length&&crypto.timingSafeEqual(actual,expected);}
async function currentUser(req){
 const token=/(?:^|;\s*)sid=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];if(!token)return null;
 const row=(await db.query('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.token=$1 AND s.expires>$2 AND u.active=1',[token,Date.now()])).rows[0];return row?{...publicUser(row),token}:null;
}
const MINUTE=60000;
// Pair: one address guessing one name. Address: one address spraying many names.
// Public name: many internet addresses targeting one name; it never blocks LAN sign-in,
// so nobody on the internet can lock the owner out of the company network.
const limits={
 pair:createLimiter({limit:5,windowMs:15*MINUTE}),
 address:createLimiter({limit:20,windowMs:15*MINUTE}),
 publicName:createLimiter({limit:30,windowMs:60*MINUTE}),
 register:createLimiter({limit:5,windowMs:60*MINUTE}),
};
const MAX_PENDING_USERS=20;
// Unknown or inactive names still pay one scrypt so response time does not reveal which names exist.
const DUMMY={salt:crypto.randomBytes(16).toString('hex'),hash:crypto.randomBytes(64).toString('hex')};
const tooMany=seconds=>{const error=fail(429,`محاولات كثيرة؛ حاول مرة أخرى بعد ${Math.max(1,Math.ceil(seconds/60))} دقيقة`);error.retryAfter=seconds;return error;};
async function login(username,password,req){
 const name=String(username||'').trim().toLowerCase().slice(0,254),address=clientAddress(req),pub=isPublicEdge(req);
 const keys=[[limits.pair,address+'|'+name],[limits.address,address],...(pub?[[limits.publicName,name]]:[])];
 const wait=Math.max(...keys.map(([limiter,key])=>limiter.blocked(key)));if(wait)throw tooMany(wait);
 const user=(await db.query('SELECT * FROM users WHERE lower(username)=$1 AND active=1',[name])).rows[0];
 const valid=await checkPassword(user||DUMMY,password);
 if(!user||!valid){for(const[limiter,key]of keys)limiter.hit(key);throw fail(401,'اسم المستخدم أو كلمة المرور غير صحيحة، أو الحساب لم يُفعّل بعد');}
 limits.pair.reset(address+'|'+name);const token=crypto.randomBytes(32).toString('hex');
 await db.query('DELETE FROM sessions WHERE expires<$1',[Date.now()]);
 await db.query('INSERT INTO sessions VALUES($1,$2,$3)',[token,user.id,Date.now()+30*86400000]);
 return {user:publicUser(user),cookie:cookie(token,30*86400,req)};
}
async function register(body,setupOnly=false,req){
 const address=clientAddress(req),wait=limits.register.blocked(address);if(wait)throw tooMany(wait);
 limits.register.hit(address);
 const username=String(body.username||'').trim(),name=String(body.name||username).trim().slice(0,100);
 if(!validUsername(username))throw fail(400,'أدخل اسم مستخدم أو بريدًا إلكترونيًا صالحًا');if(!validPassword(body.password))throw fail(400,PASSWORD_RULE);
 let first=false;
 await db.transaction(async()=>{
  await db.query("SELECT pg_advisory_xact_lock(hashtext('owner-setup'))");
  first=!(await db.query("SELECT 1 FROM users WHERE role='owner' LIMIT 1")).rowCount;
  if(setupOnly&&!first)throw fail(403,'تم إعداد النظام بالفعل');
  if(!first&&(await db.query('SELECT count(*) n FROM users WHERE active=0')).rows[0].n>=MAX_PENDING_USERS)throw fail(429,'طلبات تسجيل كثيرة بانتظار التفعيل؛ تواصل مع الإدارة');
  if((await db.query('SELECT 1 FROM users WHERE lower(username)=lower($1)',[username])).rowCount)throw fail(409,'اسم المستخدم مستخدم بالفعل');
  const user=(await db.query("INSERT INTO users(username,name,salt,hash,role,active,can_dashboard) VALUES($1,$2,'','',$3,$4,$5) RETURNING id",[username,name,first?'owner':'member',first?1:0,first?1:0])).rows[0];
  await setPassword(user.id,body.password);
  await db.query('INSERT INTO workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3)',[config.defaultWorkspaceId,user.id,first?'owner':'member']);
 });
 return first?login(username,body.password,req):{pendingApproval:true,message:'تم إنشاء حسابك. انتظر تفعيل الإدارة ثم سجّل الدخول.'};
}
module.exports={limits,MAX_PENDING_USERS,PASSWORD_RULE,validPassword,validUsername,cookie,publicUser,setPassword,checkPassword,currentUser,login,register};
