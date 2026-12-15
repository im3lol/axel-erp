// Empties the isolated test database before a test file runs. Refuses any database not named *_test.
if(!/_test$/.test(process.env.DATABASE_NAME||''))throw Error('Isolated _test database required');
const db=require('../src/database/client');
db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;').then(()=>db.close()).catch(error=>{console.error(error.message);process.exit(1);});
