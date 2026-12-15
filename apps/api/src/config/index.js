const fs=require('node:fs');
const path=require('node:path');
const integer=(name,fallback,min=1)=>{const value=Number(process.env[name]??fallback);if(!Number.isSafeInteger(value)||value<min)throw Error('Invalid '+name);return value;};
const keysDir=process.env.KEYS_DIR || path.resolve('storage/keys');
module.exports=Object.freeze({
 port:integer('PORT',3000),host:process.env.HOST || '0.0.0.0',dataDir:keysDir,keysDir,
 backupDir:process.env.BACKUP_DIR || '/backups',cookieMode:process.env.SECURE_COOKIES||'auto',
 directOrders:process.env.ORDERS_API_ENABLED!=='0',financesApi:process.env.FINANCES_API_ENABLED!=='0',autoSync:process.env.AUTO_SYNC!=='0',pollIntervalMs:integer('POLL_INTERVAL_MS',300000,60000),syncIntervalMs:integer('SYNC_INTERVAL_MS',21600000),
 defaultWorkspaceId:'00000000-0000-4000-8000-000000000001',
 database:process.env.DATABASE_URL?{connectionString:process.env.DATABASE_URL}:{
  host:process.env.DATABASE_HOST || '127.0.0.1',port:integer('DATABASE_PORT',5432),database:process.env.DATABASE_NAME || 'axel',user:process.env.DATABASE_USER || 'axel',
  password:process.env.DATABASE_PASSWORD_FILE ? fs.readFileSync(process.env.DATABASE_PASSWORD_FILE,'utf8').trim() : process.env.DATABASE_PASSWORD,
 },
});
