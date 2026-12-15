import{api}from'../core.js';
export async function openNotification(id,context){
 const query=new URLSearchParams({workspace:context.workspace.id,account:context.account?.id||'all'});
 const target=await api('/api/notifications/'+id+'/target?'+query,undefined,false);
 await api('/api/notifications/read?'+query,{id},false);
 document.dispatchEvent(new Event('axel:notifications-read'));
 const hash=(target.orderId?'order':target.page)+'?'+new URLSearchParams({notification:id,workspace:target.workspaceId,account:target.accountId,...(target.orderId?{orderId:target.orderId}:{})});
 if(location.hash.slice(1)===hash)document.dispatchEvent(new Event('axel:navigate'));else location.hash=hash;
}
