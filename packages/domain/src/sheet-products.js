const KNOWN_SHEET='1C4K3yhYSnem1gHkHjC1W9en_GeRCjH2EsmKwoqwna04';
const columns={country:0,link:1,fnsku:2,sku_sahal:3,sku:4,asin:5,name:6,quantity:7,orig_price:8,discount_amount:9,final_foreign:10,price_egp:11,price_egp_tax:12,total_tax:13,final_carrying:14,cost:15,price:16,total_shipping:17,carrying:18,office:19,tax:20,ex_rate:21,discount:22,image_link:24,duplicate_reason:27,account:28};
const headers={country:'Country',link:'Link',fnsku:'FNSKU',sku_sahal:'SKU Sahal',sku:'SKU Sahl New Amazon',asin:'ASIN',name:'Product Description',quantity:'Quantity',orig_price:'Original Unit Price',discount_amount:'Discount Amount',final_foreign:'Final Foreign Price',price_egp:'Price/unit EGP',price_egp_tax:'Price/unit EGP TAX',total_tax:'Total Price + TAX',final_carrying:'Final Price + Carrying',cost:'Office Price',price:'Amazon Selling Price',total_shipping:'Total + Shipping',carrying:'Carrying Price',office:'Office',tax:'Tax',ex_rate:'Ex.Rate',discount:'Discount',image_link:'Image Link',account:'Acount'};
const numericFields=new Set(['quantity','orig_price','discount_amount','final_foreign','price_egp','price_egp_tax','total_tax','final_carrying','cost','price','total_shipping','carrying','office','tax','ex_rate','discount']);
const origins={US:{tab:'All item',gid:0,currency:'USD'},UK:{tab:'UK NEW SHEET',gid:269128548,currency:'GBP'}};
const trim=value=>String(value??'').trim();
const number=value=>{if(typeof value==='number')return Number.isFinite(value)?value:null;if(typeof value!=='string'||!value.trim()||!/^[-+]?\d+(?:\.\d+)?$/.test(value.trim()))return null;return Number(value);};
function validate(values){
 if(!Array.isArray(values)||!values.length||!Array.isArray(values[0]))throw Error('الشيت لا يحتوي على صف عناوين صالح');
 const normalize=v=>trim(v).toLowerCase().replace(/[^a-z0-9]/g,'');
 const bad=Object.entries(headers).filter(([key,label])=>normalize(values[0][columns[key]])!==normalize(label));
 if(bad.length)throw Error('أعمدة شيت المنتجات تغيّرت: '+bad.map(([,label])=>label).join('، ')+'. لم يتم تعديل البيانات.');
}
function parse(values,{sheetId,tab,at=new Date().toISOString(),mode='service-account'}={}){
 validate(values);const products=[];
 values.slice(1).forEach((row,index)=>{
  if(!row||(!trim(row[columns.sku])&&!trim(row[columns.fnsku])&&!trim(row[columns.asin])))return;
  const p={};for(const[field,column]of Object.entries(columns))p[field]=numericFields.has(field)?number(row[column]):trim(row[column]);
  p.costKnown=p.cost!==null&&p.cost>=0;if(!p.costKnown)p.cost=null;
  const origin=sheetId===KNOWN_SHEET?origins[p.country]:null;
  Object.assign(p,{foreignCurrency:origin?.currency||'',originTab:origin?.tab||tab,sourceSheetId:sheetId,sourceTab:tab,sourceRow:index+2,costSource:'Google Sheets',costCapturedAt:at,sourceMode:mode});products.push(p);
 });
 return products;
}
module.exports={KNOWN_SHEET,columns,headers,origins,validate,parse};
