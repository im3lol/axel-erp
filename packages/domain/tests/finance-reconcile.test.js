const{test}=require('node:test');const assert=require('node:assert/strict');
const {reconcile}=require('../src/finance-reconcile');const fin=require('../src/finances-api');
const line=(source,o)=>({account:'Axel',type:'Order','order id':'O1',sku:'S1',source,...o});
test('identical lines are counted as identical',()=>{
  const res=reconcile([line('finances',{'selling fees':'-10','fba fees':'-5',total:'85'})],[line('settlement',{'selling fees':'-10','fba fees':'-5',total:'85'})]);
  assert.deepEqual(res,{compared:1,identical:1,columnOnly:0,mismatches:[],missing:[]});
});
test('same money in another column is a column-only difference',()=>{
  const res=reconcile([line('finances',{'selling fees':'-12','fba fees':'-3',total:'85'})],[line('settlement',{'selling fees':'-10','fba fees':'-5',total:'85'})]);
  assert.deepEqual(res,{compared:1,identical:0,columnOnly:1,mismatches:[],missing:[]});
});
test('a money difference is reported with both amounts',()=>{
  const res=reconcile([line('finances',{total:'85'})],[line('settlement',{total:'80'})]);
  assert.deepEqual(res,{compared:1,identical:0,columnOnly:0,mismatches:[{account:'Axel',type:'Order',orderId:'O1',sku:'S1',api:85,settlement:80,diff:5}],missing:[]});
});
test('several rows of one order + SKU are added before comparing',()=>{
  const res=reconcile([line('finances',{total:'40'}),line('finances',{total:'45'})],[line('settlement',{total:'85'})]);
  assert.deepEqual(res,{compared:1,identical:1,columnOnly:0,mismatches:[],missing:[]});
});
test('an API line with money but no settlement line is missing; a zero line is ignored',()=>{
  const res=reconcile([line('finances',{total:'50'}),line('finances',{'order id':'O2',total:'0'})],[]);
  assert.deepEqual(res,{compared:0,identical:0,columnOnly:0,mismatches:[],missing:[{account:'Axel',type:'Order',orderId:'O1',sku:'S1',api:50}]});
});
test('non order/refund lines are ignored',()=>{
  const res=reconcile([line('finances',{type:'Service Fee',total:'-30'})],[]);
  assert.deepEqual(res,{compared:0,identical:0,columnOnly:0,mismatches:[],missing:[]});
});
