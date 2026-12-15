// Isolated developer database. Explicitly opt in before copying production data.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const sourceDir = process.env.DATA_DIR || path.join(process.env.USERPROFILE || os.homedir(), 'AmazonManager', 'data');
const dir = process.env.DEV_DATA_DIR || path.join(os.tmpdir(), 'amazon-manager-dev');
fs.mkdirSync(dir, { recursive: true });
if (process.env.COPY_PRODUCTION_DATA === '1' && !fs.existsSync(path.join(dir, 'app.db'))) {
  const original = new DatabaseSync(path.join(sourceDir, 'app.db'), { readOnly: true });
  try { original.exec("VACUUM INTO '" + path.join(dir, 'app.db').replace(/'/g, "''") + "'"); } finally { original.close(); }
}
process.env.DATA_DIR = dir;
process.env.BACKUP_DIR = path.join(dir, 'backups');
process.env.AUTO_SYNC = '0';
process.env.PORT = process.env.PORT || '3100';
require('../src/index');
