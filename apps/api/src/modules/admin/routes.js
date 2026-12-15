const crypto=require('node:crypto');
const db=require('../../database/client');
const store=require('../../repositories/data.repository');
const settings=require('../../repositories/settings.repository');
const amazon=require('../../integrations/amazon');
const sheets=require('../../integrations/google-sheets');
const scopeRepository=require('../workspaces/repository');
const auth=require('../auth/service');
const {owner,fail}=require('../../services/http');
const publicGoogle=google=>({enabled:!!google.enabled,configured:!!google.key,email:google.key?.client_email||'',projectId:google.projectId||google.key?.project_id||'',sheetId:google.sheetId,tab:google.tab});
async function guard(req){owner(req);if((await db.query("SELECT 1 FROM jobs WHERE workspace_id=$1 AND status='running' AND type IN ('full','recent') AND ($2::uuid IS NULL OR account_id IS NULL OR account_id=$2) LIMIT 1",[req.scope.workspace.id,req.scope.account?.id||null])).rowCount)throw fail(409,'انتظر انتهاء المزامنة قبل تعديل الربط');}
module.exports={
 'GET /api/admin':async req=>{
  owner(req);const accounts=await amazon.readAccounts(),google=await sheets.connection(req.scope.workspace.id);const filter=scopeRepository.where(req.scope);
  return {directOrders:await require('../../services/orders-status').read(req.scope),workspace:req.scope.workspace,amazon:req.scope.accounts.map(account=>{const a=accounts.find(a=>a.name===account.name)||{};return {...account,ready:!!a.ready,hasClientId:!!a.clientId,hasClientSecret:!!a.clientSecret,hasRefreshToken:!!a.refreshToken};}),google:publicGoogle(google),counts:(await db.query('SELECT kind,count(*) count FROM rows WHERE '+filter.text+' GROUP BY kind',filter.values)).rows,users:(await db.query('SELECT count(*) total,count(*) FILTER(WHERE active=0) pending FROM users')).rows[0]};
 },
 'POST /api/admin/amazon':async(req,body)=>{
  await guard(req);const account=scopeRepository.pick(req.scope,body.accountId||body.name),current=(await amazon.readAccounts()).find(a=>a.name===account.name)||{};
  const all=await settings.get('amazon')||{};
  if(body.disconnect===true)all[account.name]={name:account.name};
  else{const next={name:account.name};for(const field of ['clientId','clientSecret','refreshToken']){if(body[field]!=null&&typeof body[field]!=='string')throw fail(400,'قيمة مفتاح غير صالحة');next[field]=String(body[field]||'').trim()||current[field]||'';if(!next[field]||next[field].length>10000)throw fail(400,'أكمل حقول مفاتيح Amazon الثلاثة');}all[account.name]=next;}
  await settings.set('amazon',all);return {ok:true};
 },
 'POST /api/admin/amazon/test':async(req,body)=>{owner(req);const account=scopeRepository.pick(req.scope,body.accountId||body.name);try{await amazon.testConnection(account.name);return {ok:true,message:'تم التحقق من اتصال '+account.name+' بأمازون'};}catch{throw fail(400,'فشل الاتصال. راجع مفاتيح الحساب وصلاحيات التطبيق.');}},
 'POST /api/admin/google':async(req,body)=>{
  await guard(req);if(req.scope.account)throw fail(400,'اختر الورك سبيس بالكامل لإدارة شيت المنتجات المشترك');
  const current=await sheets.connection(req.scope.workspace.id),name='google:'+req.scope.workspace.id;
  if(body.disconnect===true){await settings.set(name,{enabled:false,sheetId:current.sheetId,tab:current.tab,projectId:current.projectId||''});return {ok:true};}
  let key=current.key,uploadedProject='';
  if(body.serviceAccount){try{key=typeof body.serviceAccount==='string'?JSON.parse(body.serviceAccount.replace(/^\uFEFF/,'')):body.serviceAccount;if(key.type!=='service_account'||!key.client_email||crypto.createPrivateKey(key.private_key).asymmetricKeyType!=='rsa')throw Error();uploadedProject=String(key.project_id||'');key={type:'service_account',client_email:String(key.client_email),private_key:String(key.private_key)};}catch{throw fail(400,'استخدم ملف JSON صالحًا لحساب خدمة Google');}}
  const raw=String(body.sheetId||'').trim(),sheetId=/\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(raw)?.[1]||raw,tab=String(body.tab||'').trim();
  if(!/^[A-Za-z0-9_-]{10,200}$/.test(sheetId)||!tab||tab.length>100||!key)throw fail(400,'أكمل معرّف الشيت والتاب وحساب الخدمة');
  const projectId=String(body.projectId||uploadedProject||current.projectId||'').trim();
  if(projectId&&!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId))throw fail(400,'Project ID غير صالح');
  if(uploadedProject&&projectId!==uploadedProject)throw fail(400,'Project ID لا يطابق مشروع ملف حساب الخدمة');
  if(body.enabled!==undefined&&typeof body.enabled!=='boolean')throw fail(400,'حالة التحديث التلقائي غير صالحة');
  const next={enabled:body.enabled===undefined?true:body.enabled,key,sheetId,tab,projectId};
  await settings.set(name,next);return {ok:true,google:publicGoogle(next)};
 },
 'POST /api/admin/google/test':async req=>{owner(req);try{return {ok:true,message:await sheets.testConnection(req.scope.workspace.id)};}catch{throw fail(400,'فشل قراءة الشيت. راجع المشاركة واسم التاب وتوافق الأعمدة.');}},
 'POST /api/admin/google/sync':async req=>{await guard(req);if(req.scope.account)throw fail(400,'مزامنة المنتجات تتم على مستوى الورك سبيس');return {message:await sheets.syncProducts(req.scope.workspace.id)};},
 'POST /api/admin/backup':async req=>{owner(req);const row=(await db.query("INSERT INTO jobs(type,workspace_id,requested_by) VALUES('backup',$1,$2) ON CONFLICT DO NOTHING RETURNING id",[req.scope.workspace.id,req.user.id])).rows[0];return {queued:true,jobId:row?.id||null,message:'تم طلب نسخة PostgreSQL احتياطية'};},
 'GET /api/users':async req=>{owner(req);return {rows:(await db.query('SELECT * FROM users ORDER BY id')).rows.map(auth.publicUser)};},
 'POST /api/users':async(req,body)=>{
  owner(req);if(!auth.validUsername(body.username)||!auth.validPassword(body.password))throw fail(400,auth.PASSWORD_RULE+'، مع اسم مستخدم صالح');
  await db.transaction(async()=>{const user=(await db.query("INSERT INTO users(username,name,salt,hash,can_dashboard) VALUES($1,$2,'','',$3) RETURNING id",[body.username,String(body.name||body.username).slice(0,100),body.canDashboard?1:0])).rows[0];await auth.setPassword(user.id,body.password,false);await db.query('INSERT INTO workspace_members(workspace_id,user_id) VALUES($1,$2)',[req.scope.workspace.id,user.id]);});return {ok:true};
 },
 'POST /api/users/update':async(req,body)=>{
  owner(req);const user=(await db.query('SELECT * FROM users WHERE id=$1',[Number(body.id)])).rows[0];if(!user)throw fail(404,'المستخدم غير موجود');
  if(user.role==='owner')throw fail(403,'المالك يغيّر كلمة مروره من صفحة حسابي');
  await db.transaction(async()=>{
   if('active'in body){await db.query('UPDATE users SET active=$1 WHERE id=$2',[body.active?1:0,user.id]);await db.query('DELETE FROM sessions WHERE user_id=$1',[user.id]);}
   if('canDashboard'in body)await db.query('UPDATE users SET can_dashboard=$1 WHERE id=$2',[body.canDashboard?1:0,user.id]);
   if(body.password){if(!auth.validPassword(body.password))throw fail(400,auth.PASSWORD_RULE);await auth.setPassword(user.id,body.password,false);await db.query('DELETE FROM sessions WHERE user_id=$1',[user.id]);}
   if(body.workspaceId){if(!(await db.query('SELECT 1 FROM workspaces WHERE id=$1',[body.workspaceId])).rowCount)throw fail(400,'الورك سبيس غير موجودة');await db.query('INSERT INTO workspace_members(workspace_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[body.workspaceId,user.id]);}
  });return {ok:true};
 },
};
