// Forgotten owner password: removes the owner account so the app shows the "create owner account" screen again.
// Business data and team accounts are not touched. Usage: node tools/reset-owner.js
const { db } = require('../db');
const owners = db.prepare("SELECT id, username FROM users WHERE role = 'owner'").all();
for (const o of owners) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(o.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(o.id);
  console.log('Removed owner account:', o.username);
}
console.log(owners.length ? 'Open the app and create the owner account again.' : 'No owner account found.');
