const db=require('../../database/client');
const repository=require('./repository');
const {owner,fail}=require('../../services/http');
module.exports={
 'GET /api/workspaces':async req=>({workspaces:await repository.list(req.user)}),
 'POST /api/workspaces':async(req,body)=>{
  owner(req);const name=String(body.name||'').trim();if(name.length<2||name.length>100)throw fail(400,'اسم الورك سبيس من حرفين إلى 100 حرف');
  const slug=String(body.slug||'workspace-'+Date.now()).toLowerCase();if(!/^[a-z0-9-]{2,60}$/.test(slug))throw fail(400,'المعرّف يستخدم حروفًا إنجليزية وأرقامًا وشرطة');
  const workspace=(await db.query('INSERT INTO workspaces(name,slug) VALUES($1,$2) RETURNING *',[name,slug])).rows[0];return {workspace};
 },
 'POST /api/workspaces/rename':async(req,body)=>{owner(req);const name=String(body.name||'').trim();if(name.length<2||name.length>100)throw fail(400,'أدخل اسمًا صالحًا');await db.query('UPDATE workspaces SET name=$1 WHERE id=$2',[name,req.scope.workspace.id]);return {ok:true};},
 'POST /api/accounts':async(req,body)=>{
  owner(req);if(req.scope.account)throw fail(400,'اختر الورك سبيس بالكامل لإضافة حساب');
  const name=String(body.name||'').trim();if(!/^[A-Za-z0-9 _-]{2,60}$/.test(name))throw fail(400,'اسم الحساب من حرفين إلى 60 حرفًا إنجليزيًا أو رقمًا');
  const account=(await db.query('INSERT INTO amazon_accounts(workspace_id,name,color) VALUES($1,$2,$3) RETURNING id,workspace_id,name,marketplace,color',[req.scope.workspace.id,name,['blue','purple','green','orange'].includes(body.color)?body.color:'blue'])).rows[0];return {account};
 },
};
