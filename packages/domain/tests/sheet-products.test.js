const{test}=require('node:test');
const assert=require('node:assert/strict');
const model=require('../src/sheet-products');
const header=()=>{const row=[];for(const[k,v]of Object.entries(model.headers))row[model.columns[k]]=v;return row;};
test('sheet cost mapping preserves evaluated EGP cost and foreign currency; zero and missing costs are unknown',()=>{
 const make=(country,cost)=>{const row=[];row[0]=country;row[4]=' SKU ';row[15]=cost;row[28]='Axel';row[8]=10;row[21]=55;return row;};
 const products=model.parse([header(),make('US',123.45),make('UK',0),make('US','#N/A')],{sheetId:model.KNOWN_SHEET,tab:'Master sheet 1.0'});
 assert.equal(products[0].cost,123.45);assert.equal(products[0].foreignCurrency,'USD');assert.equal(products[0].originTab,'All item');assert.equal(products[0].sourceRow,2);assert.equal(products[0].sku,'SKU');
 assert.equal(products[1].foreignCurrency,'GBP');assert.equal(products[1].cost,null);assert.equal(products[1].costKnown,false);assert.equal(products[2].cost,null);assert.equal(products[2].costKnown,false);
});
test('changed columns fail before import; unrelated sheets do not inherit US/UK provenance',()=>{
 const bad=header();[bad[15],bad[16]]=[bad[16],bad[15]];assert.throws(()=>model.parse([bad]),/Office Price/);
 const row=[];row[0]='UK';row[4]='SKU';row[15]=10;const product=model.parse([header(),row],{sheetId:'other',tab:'Costs'})[0];assert.equal(product.foreignCurrency,'');assert.equal(product.originTab,'Costs');
});
