import{state}from'../core.js';
const prefix='axel.order-list.v1:';
export function newReturnToken(){return globalThis.crypto?.randomUUID?.()||'list-'+Date.now()+'-'+Math.random().toString(36).slice(2);}
export function saveReturnState(token,value){try{window.sessionStorage.setItem(prefix+token,JSON.stringify({...value,userId:state.user.id,at:Date.now()}));const keys=Object.keys(window.sessionStorage).filter(key=>key.startsWith(prefix));if(keys.length>30){keys.sort((a,b)=>JSON.parse(window.sessionStorage.getItem(a)).at-JSON.parse(window.sessionStorage.getItem(b)).at);keys.slice(0,keys.length-30).forEach(key=>window.sessionStorage.removeItem(key));}}catch{}}
export function readReturnState(token){
 if(!token||!/^[-a-zA-Z0-9_]{1,120}$/.test(token))return null;
 try{const value=JSON.parse(window.sessionStorage.getItem(prefix+token));if(!value||value.userId!==state.user?.id||Date.now()-value.at>7200000||value.at>Date.now()+60000||!['orders','sales'].includes(value.view)||!value.workspaceId||!value.model||typeof value.model.q!=='string'||!Array.isArray(value.model.filters?.rules))return null;return value;}catch{return null;}
}
export function orderHref(orderId,accountId,workspaceId=state.workspace.id,returnToken=null){return '#order?'+new URLSearchParams({orderId,workspace:workspaceId,account:accountId,...(returnToken?{return:returnToken}:{})});}
export function ordersReturnHref(token,workspaceId=state.workspace.id,accountId=state.account?.id||'all'){
 const snapshot=readReturnState(token);if(snapshot&&snapshot.workspaceId===workspaceId)return '#'+snapshot.view+'?'+new URLSearchParams({workspace:snapshot.workspaceId,account:snapshot.accountId,restore:token,...(snapshot.notification?{notification:snapshot.notification}:{})});
 return '#orders?'+new URLSearchParams({workspace:workspaceId,account:accountId});
}
