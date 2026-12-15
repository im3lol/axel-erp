const path = require('node:path');
const os = require('node:os');

const integer = (name, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`Invalid ${name}`);
  return value;
};
const home = path.join(process.env.USERPROFILE || os.homedir(), 'AmazonManager');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(home, 'data'));
module.exports = Object.freeze({
  port: integer('PORT', 3000, 1, 65535),
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  backupDir: path.resolve(process.env.BACKUP_DIR || path.join(dataDir, '../backups')),
  backupRetention: integer('BACKUP_RETENTION', 14),
  backupsEnabled: process.env.BACKUPS_ENABLED !== '0',
  autoSync: process.env.AUTO_SYNC !== '0',
  syncIntervalMs: integer('SYNC_INTERVAL_MS', 6 * 3600000),
  pollIntervalMs: integer('POLL_INTERVAL_MS', 5 * 60000, 60000),
  secureCookies: process.env.SECURE_COOKIES === '1',
});
