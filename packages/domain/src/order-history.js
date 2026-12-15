// Field-level change history for one order line. Pure: the caller stores the result.
const TRACKED=[
 ['order-status','حالة الطلب'],
 ['item-status','حالة البند'],
 ['quantity','الكمية'],
 ['item-price','قيمة البند'],
 ['shipping-price','الشحن'],
 ['item-promotion-discount','الخصم'],
 ['fulfillment-channel','طريقة التنفيذ'],
 ['sales-channel','قناة البيع'],
];
const API_TRACKED=[['quantityFulfilled','الكمية المشحونة'],['quantityUnfulfilled','الكمية غير المشحونة']];
const text=v=>v===null||v===undefined?'':String(v).trim();
// "10" and "10.00" from two exports are the same amount; text values compare as written.
const same=(a,b)=>{const x=text(a),y=text(b);if(x===y)return true;return x!==''&&y!==''&&Number.isFinite(Number(x))&&Number.isFinite(Number(y))&&Number(x)===Number(y);};
const value=v=>text(v)===''?null:text(v);
function orderChanges(before,after){
 if(!after)return [];
 const changes=[];
 for(const[field,label]of TRACKED){
  if(!before){if(value(after[field])!==null)changes.push({field,label,before:null,after:value(after[field])});continue;}
  if(!same(before[field],after[field]))changes.push({field,label,before:value(before[field]),after:value(after[field])});
 }
 for(const[field,label]of API_TRACKED){
  const a=after._ordersApi?.[field],b=before?._ordersApi?.[field];
  if(a===undefined||a===null)continue;
  if(!before||!same(b,a))changes.push({field:'_ordersApi.'+field,label,before:before?value(b):null,after:value(a)});
 }
 return changes;
}
const stamp=v=>{const t=Date.parse(text(v));return Number.isFinite(t)?new Date(t).toISOString():null;};
// One stored event per changed line; null when nothing tracked changed.
function orderEvent({workspaceId,accountId,lineKey,before,after,source}){
 if(!accountId||!after)return null;
 const changes=orderChanges(before,after);
 if(before&&!changes.length)return null;
 return {workspace_id:workspaceId,account_id:accountId,order_id:text(after['amazon-order-id']),line_key:lineKey,sku:text(after.sku)||null,source,change_type:before?'updated':'created',amazon_time:stamp(after['last-updated-date']),changes};
}
module.exports={TRACKED,orderChanges,orderEvent};
