const { test } = require('node:test');
const assert = require('node:assert/strict');
const logic = require('../src/domain/logic');
const { parseReport, parseDelimited } = require('../src/domain/importers');
test('ledger dates use month/day/year and prefer ISO timestamps',()=>{
  assert.equal(logic.parseLedgerDate({date:'06/11/2026'}),'2026-06-11');
  assert.equal(logic.parseLedgerDate({date:'06/11/2026','date and time':'2026-06-11T01:00:00+0100'}),'2026-06-11');
});
test('quoted report cells and order detection', () => {
  assert.deepEqual(parseDelimited('sku,name\nA,"one,two"', ','), [['sku', 'name'], ['A', 'one,two']]);
  assert.equal(parseReport('amazon-order-id\tpurchase-date\tsku\n1\t2026-10-01\tA').kind, 'orders');
});
test('same SKU is isolated by seller, including shared-ASIN orders and fees',()=>{
  const s={products:[{sku:'SAME',asin:'ASIN',account:'Axel',cost:10},{sku:'SAME',asin:'ASIN',account:'Novena',cost:20}],shipments:[],orders:[{account:'Axel',sku:'SAME','amazon-order-id':'ORDER','purchase-date':'2026-10-01',quantity:1,'item-price':30},{account:'Novena',sku:'SAME','amazon-order-id':'ORDER','purchase-date':'2026-10-01',quantity:1,'item-price':50}],returns:[],transactions:[{account:'Axel','date/time':'2026-10-01',type:'Service Fee',other:-5}],reimbursements:[],removals:[],fbastock:[{account:'Axel',sku:'SAME',fulfillable:2},{account:'Novena',sku:'SAME',fulfillable:3}]};
  const d=logic.build(s,'2026-11-01');
  assert.deepEqual(d.inventory.map(i=>[i.account,i.stock,i.cost]),[['Axel',2,10],['Novena',3,20]]);
  assert.deepEqual(d.orders.map(o=>o.totalCost),[10,20]);
  assert.equal(d.expenses[0].account,'Axel');
});
test('Amazon-only items have an account but no invented acquisition cost',()=>{
  const s={products:[],shipments:[],orders:[{account:'Novena',sku:'A','amazon-order-id':'1','purchase-date':'2026-10-01',quantity:1,'item-price':50}],returns:[],transactions:[],reimbursements:[],removals:[]};
  const d=logic.build(s);
  assert.equal(d.orders[0].account,'Novena');
  assert.equal(d.orders[0].productFound,false);
  assert.equal(logic.dashboard(d,'2026-10-01','2026-10-31').find(r=>r.metric==='Net Profit').novena,null);
});
test('empty store produces finite dashboard values', () => {
  const store = { products: [], shipments: [], orders: [], returns: [], transactions: [], reimbursements: [], removals: [], ledger: [] };
  for (const row of logic.dashboard(logic.build(store), '2026-10-01', '2026-10-31')) assert.ok(Number.isFinite(row.total));
});
