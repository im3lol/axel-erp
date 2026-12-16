const {test}=require('node:test');
const assert=require('node:assert/strict');
const {pnlLines}=require('../src/modules/reports/pnl');

test('costs are negative, income positive, labels come from metrics', ()=>{
 const profit={rows:[
   {metric:'Gross Sales',total:100,byAccount:[]},
   {metric:'Orders Product Cost',total:40,byAccount:[]},
   {metric:'Net Profit',total:60,byAccount:[]}
 ]};
 const lines=pnlLines(profit,[{id:'a1',name:'Axel'}]);
 assert.strictEqual(lines.length,3);
 assert.strictEqual(lines[0].total,100);
 assert.strictEqual(lines[1].total,-40);
 assert.strictEqual(lines[2].total,60);
 assert.strictEqual(lines[1].sub,true);
 assert.strictEqual(lines[2].strong,true);
 assert.strictEqual(lines[0].label,'إجمالي المبيعات (product sales)');
 assert.deepStrictEqual(lines[0].byAccount,[]);
});

test('null stays null per account and in total', ()=>{
 const accounts=[{id:'a1',name:'Axel'},{id:'a2',name:'Novena'}];
 const profit={rows:[
   {metric:'Net Profit',total:null,byAccount:[
     {id:'a1',name:'Axel',value:10},
     {id:'a2',name:'Novena',value:null}
   ]}
 ]};
 const lines=pnlLines(profit,accounts);
 assert.strictEqual(lines[0].total,null);
 assert.strictEqual(lines[0].byAccount[0].value,10);
 assert.strictEqual(lines[0].byAccount[1].value,null);
});

test('a zero cost is 0, not -0', ()=>{
 const profit={rows:[
   {metric:'Ads',total:0,byAccount:[{id:'a1',name:'Axel',value:0}]}
 ]};
 const lines=pnlLines(profit,[{id:'a1',name:'Axel'}]);
 assert(Object.is(lines[0].total,0));
});
