const db=require('../../database/client');
const auth=require('./service');
const {fail}=require('../../services/http');
module.exports={
 'GET /api/me':async req=>({user:req.user?Object.fromEntries(Object.entries(req.user).filter(([key])=>key!=='token')):null,needsSetup:!(await db.query("SELECT 1 FROM users WHERE role='owner' LIMIT 1")).rowCount}),
 'POST /api/login':async(req,body)=>auth.login(body.username,body.password,req),
 'POST /api/register':async(req,body)=>auth.register(body,false,req),
 'POST /api/setup':async(req,body)=>auth.register(body,true,req),
 'POST /api/logout':async req=>{if(req.user)await db.query('DELETE FROM sessions WHERE token=$1',[req.user.token]);return {ok:true,cookie:auth.cookie('',0,req)};},
 'POST /api/password':async(req,body)=>{
  const user=(await db.query('SELECT * FROM users WHERE id=$1',[req.user.id])).rows[0];
  if(!await auth.checkPassword(user,body.old))throw fail(400,'كلمة المرور الحالية غير صحيحة');
  if(!auth.validPassword(body.new))throw fail(400,auth.PASSWORD_RULE);
  if(body.old===body.new)throw fail(400,'اختر كلمة مرور مختلفة');
  await auth.setPassword(user.id,body.new);await db.query('DELETE FROM sessions WHERE user_id=$1 AND token<>$2',[user.id,req.user.token]);return {ok:true};
 },
};
