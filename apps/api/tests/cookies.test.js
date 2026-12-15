const {test,after}=require('node:test');
const assert=require('node:assert/strict');
process.env.SECURE_COOKIES='auto';
const auth=require('../src/modules/auth/service');
const db=require('../src/database/client');
after(()=>db.close());
test('LAN HTTP sessions work without Secure while proxied HTTPS keeps Secure',()=>{
 const http={headers:{'x-forwarded-proto':'http'},socket:{}};
 const https={headers:{'x-forwarded-proto':'https'},socket:{}};
 assert.ok(!auth.cookie('token',3600,http).includes('; Secure'));
 assert.ok(auth.cookie('token',3600,https).includes('; Secure'));
 assert.ok(auth.cookie('',0,https).includes('; Secure'));
 assert.ok(auth.cookie('token',3600,http).includes('HttpOnly; SameSite=Lax'));
});
