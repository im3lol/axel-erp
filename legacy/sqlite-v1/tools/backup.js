const store = require('../src/infrastructure/database');
try { console.log(store.dailyBackup(true)); } finally { store.db.close(); }
