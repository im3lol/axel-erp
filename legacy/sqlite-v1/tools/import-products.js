// Operator-only import from an authenticated, read-only Google Drive snapshot.
// Usage: JSON on stdin: {sheetId,tab,at,products:[...]}. Never stores connector credentials.
let input='';
process.stdin.on('data',chunk=>{input+=chunk;if(input.length>20e6)throw new Error('Product snapshot too large');});
process.stdin.on('end',()=>{
  const store=require('../src/infrastructure/database');
  try {
    const snapshot=JSON.parse(input);
    if(!Array.isArray(snapshot.products)||!snapshot.sheetId||!snapshot.tab)throw new Error('Invalid snapshot');
    const products=[];let resolved=0,unresolved=0,missingCosts=0;
    for(const row of snapshot.products){
      const p={};
      for(const field of ['sku','fnsku','asin','name','country','link','image_link','account'])p[field]=String(row[field]??'').trim();
      if(!p.sku&&!p.fnsku&&!p.asin)continue;
      if(!['Axel','Novena'].includes(p.account)){
        const accounts=store.db.prepare("SELECT DISTINCT account FROM account_records WHERE kind IN ('fbastock','listing') AND json_extract(data,'$.sku')=?").all(p.sku).map(r=>r.account).filter(a=>['Axel','Novena'].includes(a));
        if(accounts.length===1){p.account=accounts[0];resolved++;}else{p.account='Unclassified';unresolved++;}
      }
      for(const field of ['cost','price','quantity'])if(typeof row[field]==='number'&&Number.isFinite(row[field]))p[field]=row[field];
      p.costKnown=Number.isFinite(p.cost);
      if(!p.costKnown)missingCosts++;
      p.costSource='Google Sheets snapshot';
      p.costCapturedAt=snapshot.at;
      products.push(p);
    }
    const current=store.db.prepare("SELECT COUNT(*) n FROM rows WHERE kind='product'").get().n;
    if(!products.length||products.length<current*0.8)throw new Error('Refusing incomplete product snapshot');
    store.dailyBackup(true);
    store.freezeOrderCosts();
    store.replaceKind('product',products);
    store.setNote('product-source','snapshot',JSON.stringify({sheetId:snapshot.sheetId,tab:snapshot.tab,at:snapshot.at,rows:products.length,resolved,unresolved,missingCosts,basis:'Sheet reference cost at import; historical acquisition cost not independently verified'}));
    store.freezeOrderCosts();store.refreshSummaries();
    store.notify('','products','تم تحديث المنتجات وتكاليفها من شيت الشركة',{count:products.length,unresolved,missingCosts});
    store.dailyBackup(true);
    console.log(JSON.stringify({imported:products.length,resolved,unresolved,missingCosts}));
  } finally {store.db.close();}
});
