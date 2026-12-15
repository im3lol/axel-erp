const{test}=require('node:test');const assert=require('node:assert/strict');const{present}=require('../src/modules/reports/cost-presentation');
test('display/export representation distinguishes absent cost, true zero and frozen cost without mutating domain rows',()=>{
 const raw={unitCost:0,totalCost:0,productFound:false,costFrozen:false},unknown=present('orders',raw);assert.equal(unknown.unitCost,null);assert.equal(unknown.totalCost,null);assert.equal(raw.unitCost,0);assert.equal(unknown.costStatus,'ناقصة');
 assert.equal(present('orders',{...raw,productFound:true}).unitCost,0);assert.equal(present('orders',{...raw,costFrozen:true,unitCost:25,totalCost:50}).totalCost,50);
 assert.equal(present('inventory',{cost:0,costKnown:false,stock:3,stockValue:0}).stockValue,null);assert.equal(present('shipments',{costKnown:false,unitCost:0,total:0,missing:1,lossValue:0}).lossValue,null);
});
