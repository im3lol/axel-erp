// Called within one seller. SKU/FNSKU can identify an ASIN, never choose its cost.
// shared: cost-sheet rows of the workspace's OTHER sellers. The purchase cost of a product does not depend on which
// seller account sells it, so an ASIN that has no row under this seller takes the cost of the same ASIN's row under
// another seller (when that cost is unambiguous). Rows of this seller always win.
const text=value=>String(value??'').trim();
const valid=value=>value!==null&&value!==undefined&&String(value).trim()!==''&&Number.isFinite(Number(value))&&Number(value)>=0;
function createCostReference(products,identifiers=[],policies=[],shared=[]){
 const sharedAsins=new Map();for(const p of shared){const asin=text(p.asin);if(!asin||p.source==='amazon')continue;if(!sharedAsins.has(asin))sharedAsins.set(asin,[]);sharedAsins.get(asin).push(p);}
 const selections=new Map(policies.map(p=>[text(p.asin),p]));
 const asins=new Map(),skuAsins=new Map(),fnskuAsins=new Map(),internalAsins=new Map();
 for(const p of [...products,...identifiers]){
  const asin=text(p.asin);if(!asin)continue;
  for(const [value,index]of [[p.sku||p.msku,skuAsins],[p.fnsku,fnskuAsins],[p.sku_sahal,internalAsins]]){const key=text(value);if(!key)continue;if(!index.has(key))index.set(key,new Set());index.get(key).add(asin);}
 }
 for(const p of products){
  const asin=text(p.asin);if(!asin)continue;
  // Synthetic Amazon products describe identifiers; they are not acquisition-cost sources.
  if(p.source==='amazon')continue;
  if(!asins.has(asin))asins.set(asin,[]);asins.get(asin).push(p);
 }
 return (sku,asin,fnsku='',internalSku='')=>{
  const direct=text(asin),sellerCandidates=new Set([...(skuAsins.get(text(sku))||[]),...(internalAsins.get(text(sku))||[])]);
  const evidence=[['SKU / الكود الداخلي',sellerCandidates],['FNSKU',fnskuAsins.get(text(fnsku))],['الكود الداخلي',internalAsins.get(text(internalSku))]].filter(([,set])=>set?.size);
  const intersection=evidence.length?[...evidence[0][1]].filter(value=>evidence.every(([,set])=>set.has(value))):[];
  const ambiguous=!direct&&evidence.length>0&&intersection.length!==1;
  const matchedAsin=direct||(intersection.length===1?intersection[0]:'');
  const selection=selections.get(matchedAsin),mode=selection?.mode||'auto';
  const own=asins.get(matchedAsin)||[],borrowed=!own.length&&mode==='auto'&&sharedAsins.has(matchedAsin);
  const allCandidates=borrowed?sharedAsins.get(matchedAsin):own,candidates=mode==='country'?allCandidates.filter(p=>text(p.country)===text(selection.country)):allCandidates;
  const known=candidates.filter(p=>p.costKnown!==false&&valid(p.cost));
  const costs=[...new Set(known.map(p=>Number(p.cost)))];
  // Owner rule (2026-12-16): different costs for one ASIN and no choice made -> the US cost is the default.
  const usCosts=mode==='auto'&&costs.length>1?[...new Set(known.filter(p=>text(p.country)==='US').map(p=>Number(p.cost)))]:[],usDefault=usCosts.length===1;
  const costKnown=!!matchedAsin&&(mode==='manual'?valid(selection.manualCost):(costs.length===1||usDefault));
  const costReason=ambiguous?'أكواد المنتج متعارضة أو تشير لأكثر من ASIN':!matchedAsin?'ASIN غير متاح':mode==='manual'?(costKnown?'':'التكلفة اليدوية غير صالحة'):!candidates.length?(mode==='country'?'لا يوجد مرجع تكلفة للبلد المختار':'ASIN غير موجود في مرجع التكلفة'):costs.length>1&&!usDefault?'تكاليف مختلفة لنفس ASIN':!costKnown?'تكلفة ASIN غير متاحة':'';
  return {asin:matchedAsin,cost:costKnown?(mode==='manual'?Number(selection.manualCost):usDefault?usCosts[0]:costs[0]):0,costKnown,costReason,costCountries:[...new Set(allCandidates.map(p=>(text(p.country)||'غير محدد')+': '+(p.costKnown!==false&&valid(p.cost)?Number(p.cost):'غير متاحة')))].join(' · '),costSelection:mode,costCountry:mode==='country'?selection.country:'',identifierBasis:direct?'ASIN مباشر':matchedAsin?evidence.map(([label])=>label).join(' + ')+' → ASIN':'غير محسوم',costBasis:costKnown?(mode==='manual'?'تكلفة يدوية معتمدة · EGP':mode==='country'?'Office Price · '+selection.country+' · EGP':usDefault?'Office Price · US (الافتراضي عند اختلاف التكلفة) · EGP':borrowed?'Office Price من صف نفس ASIN تحت حساب '+[...new Set(known.map(p=>text(p.account)))].join('، ')+' في الشيت':'Office Price حسب ASIN داخل الحساب'):'غير متاحة',costBorrowedFrom:costKnown&&borrowed?[...new Set(known.map(p=>text(p.account)))].join('، '):'',costSourceRow:costKnown&&mode!=='manual'?known[0].sourceRow||null:null};
 };
}
module.exports={createCostReference};
