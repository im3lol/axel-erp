const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, dir } = require('./database');

db.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
const keyFile = path.join(dir, 'settings.key');
function key() {
  if (!fs.existsSync(keyFile)) {
    if (db.prepare('SELECT 1 FROM settings LIMIT 1').get()) throw new Error('Missing settings encryption key; restore data/settings.key from backup');
    fs.writeFileSync(keyFile, crypto.randomBytes(32), { flag: 'wx', mode: 0o600 });
  }
  return fs.readFileSync(keyFile);
}
function get(name) {
  const row = db.prepare('SELECT value FROM settings WHERE name = ?').get(name);
  if (!row) return null;
  const [iv, tag, encrypted] = row.value.split('.').map(v => Buffer.from(v, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8'));
}
function set(name, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const encoded = [iv, cipher.getAuthTag(), encrypted].map(v => v.toString('base64')).join('.');
  db.prepare('INSERT INTO settings (name,value) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value').run(name, encoded);
}
module.exports = { get, set };
