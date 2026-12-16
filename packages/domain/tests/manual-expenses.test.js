const {test}=require('node:test');
const assert=require('node:assert/strict');
const m=require('../src/manual-expenses');

test('columns are found by name in any order',()=>{
  const values=[['Amount','Notes','Date','Account'],[100,'rent','2026-11-05','Axel']];
  const rows=m.parse(values,{accounts:['Axel','Novena']});
  assert.deepEqual(rows,[{
    account:'Axel',
    date:'2026-11-05',
    amount:100,
    description:'rent',
    source:'Google Sheets manual',
    sourceRow:2,
    split:false
  }]);
});
test('a monthly totals sheet (Month, Amount) records each month on its 1st, split between accounts; zero rows are skipped',()=>{
  const rows=m.parse([['Month','Amount'],['1899-12',0],['2026-11',161061.38],['10/2026',100]],{accounts:['Axel','Novena']});
  assert.deepEqual(rows.map(r=>[r.account,r.date,r.amount,r.split,r.description]),[
    ['Axel','2026-11-01',80530.69,true,'مصاريف يدوية شهر 2026-11'],['Novena','2026-11-01',80530.69,true,'مصاريف يدوية شهر 2026-11'],
    ['Axel','2026-10-01',50,true,'مصاريف يدوية شهر 2026-10'],['Novena','2026-10-01',50,true,'مصاريف يدوية شهر 2026-10']]);
});

test('a row without an account is split equally in cents',()=>{
  const values=[['Date','Amount','Account'],['2026-11-10',161061.38,'']];
  const rows=m.parse(values,{accounts:['Axel','Novena']});
  assert.strictEqual(rows.length,2);
  const amounts=rows.map(r=>r.amount).sort((a,b)=>a-b);
  assert.deepEqual(amounts,[80530.69,80530.69]);
  rows.forEach(r=>assert.strictEqual(r.split,true));
  assert.deepStrictEqual(rows.map(r=>r.account),['Axel','Novena']);

  const values2=[['Date','Amount'],['2026-11-10',0.03]];
  const rows2=m.parse(values2,{accounts:['Axel','Novena']});
  assert.strictEqual(rows2.length,2);
  const amounts2=rows2.map(r=>r.amount).sort((a,b)=>a-b);
  assert.deepEqual(amounts2,[0.01,0.02]);
});

test('account is matched ignoring case; amounts with commas',()=>{
  const values=[['date','amount','acount'],['2026-11-01','1,250.50','novena']];
  const rows=m.parse(values,{accounts:['Axel','Novena']});
  assert.deepEqual(rows,[{
    account:'Novena',
    date:'2026-11-01',
    amount:1250.5,
    description:'',
    source:'Google Sheets manual',
    sourceRow:2,
    split:false
  }]);
});

test('blank rows are skipped',()=>{
  const values=[['Date','Amount'],['',''],['2026-11-02',5]];
  const rows=m.parse(values,{accounts:['Axel']});
  assert.strictEqual(rows.length,1);
  assert.deepStrictEqual(rows[0],{
    account:'Axel',
    date:'2026-11-02',
    amount:5,
    description:'',
    source:'Google Sheets manual',
    sourceRow:3,
    split:false
  });
});

test('missing Date or Amount column stops the sync',()=>{
  assert.throws(()=>m.parse([['Day','Amount']],{accounts:['Axel']}),/Date أو Amount/);
});

test('bad date or amount stops the sync with row numbers',()=>{
  assert.throws(()=>m.parse([['Date','Amount'],['2026-11-01',5],['soon',7],['2026-11-03','abc']],{accounts:['Axel']}),/3، 4/);
});

test('unknown account stops the sync',()=>{
  assert.throws(()=>m.parse([['Date','Amount','Account'],['2026-11-01',5,'Other']],{accounts:['Axel','Novena']}),/حساب غير معروف/);
});

test('sheet date serial numbers are read',()=>{
  const values=[['Date','Amount'],[46331,10]];
  const rows=m.parse(values,{accounts:['Axel']});
  assert.deepEqual(rows,[{
    account:'Axel',
    date:'2026-11-05',
    amount:10,
    description:'',
    source:'Google Sheets manual',
    sourceRow:2,
    split:false
  }]);
});
