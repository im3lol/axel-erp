const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const db=require('../database/client');
const config=require('../config');
const keyFile=path.join(config.keysDir,'settings.key');
async function key(){
 if(!fs.existsSync(keyFile)){
  if((await db.query('SELECT 1 FROM settings LIMIT 1')).rowCount)throw Error('Restore the settings encryption key before starting the application');
  fs.mkdirSync(config.keysDir,{recursive:true});
  try{fs.writeFileSync(keyFile,crypto.randomBytes(32),{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}
 }
 return fs.readFileSync(keyFile);
}
async function get(name){
 const row=(await db.query('SELECT value FROM settings WHERE name=$1',[name])).rows[0];if(!row)return null;
 const[iv,tag,encrypted]=row.value.split('.').map(v=>Buffer.from(v,'base64'));
 const decipher=crypto.createDecipheriv('aes-256-gcm',await key(),iv);decipher.setAuthTag(tag);
 return JSON.parse(Buffer.concat([decipher.update(encrypted),decipher.final()]).toString('utf8'));
}
async function set(name,value){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',await key(),iv);
 const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 const encoded=[iv,cipher.getAuthTag(),encrypted].map(v=>v.toString('base64')).join('.');
 await db.query('INSERT INTO settings VALUES($1,$2) ON CONFLICT(name) DO UPDATE SET value=excluded.value',[name,encoded]);
}
module.exports={get,set};
