const crypto = require('node:crypto');
module.exports = function createAuth(db, config, fail) {
const SECURE = config.secureCookies;
const SESSION_DAYS = 30;
// ---------- auth ----------
const hashPassword = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex');
const PASSWORD_DAYS = 365;
const PASSWORD_RULE = 'كلمة المرور 12 حرفاً على الأقل وفيها رمز خاص واحد على الأقل (مثل ! أو @ أو #)';
// selfChosen=false (the owner typed it for someone else) leaves the change date empty, so the user must replace it at first login
const setPassword = (id, password, selfChosen) => {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE users SET salt = ?, hash = ?, password_changed_at = ? WHERE id = ?').run(salt, hashPassword(password, salt), selfChosen ? Date.now() : null, id);
};
const makeUser = (username, name, password, role, canDashboard) => {
  const r = db.prepare("INSERT INTO users (username, name, salt, hash, role, can_dashboard) VALUES (?, ?, '', '', ?, ?)").run(username, name, role, canDashboard ? 1 : 0);
  setPassword(Number(r.lastInsertRowid), password, role === 'owner');
};
const checkPassword = (u, pw) => crypto.timingSafeEqual(Buffer.from(hashPassword(pw, u.salt), 'hex'), Buffer.from(u.hash, 'hex'));
const userCount = () => db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'owner'").get().n;   // setup runs while there is no owner
// what the user must finish before using the app: a new password (never self-chosen, or older than a year)
const pendingStep = u => !u.password_changed_at || Date.now() - u.password_changed_at > PASSWORD_DAYS * 86400000 ? 'password' : null;
const publicUser = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, canDashboard: u.role === 'owner' || !!u.can_dashboard, active: !!u.active, pending: pendingStep(u) });
const cookie = (token, maxAge) => `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`;

function currentUser(req) {
  const m = /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '');
  if (!m) return null;
  const s = db.prepare('SELECT user_id, expires FROM sessions WHERE token = ?').get(m[1]);
  if (!s || s.expires < Date.now()) return null;
  const u = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(s.user_id);
  return u ? { ...publicUser(u), token: m[1] } : null;
}
const failures = new Map();   // username -> { n, until }
const validPassword = pw => typeof pw === 'string' && pw.length >= 12 && /[^A-Za-z0-9]/.test(pw);
const validUsername = u => typeof u === 'string' && (/^[A-Za-z0-9._-]{3,32}$/.test(u) || (u.length <= 254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(u)));

const PUBLIC = new Set(['GET /api/me', 'POST /api/setup', 'POST /api/register', 'POST /api/login', 'POST /api/logout']);
// reachable while a password change is still pending
const PENDING_OK = new Set([...PUBLIC, 'POST /api/password']);
const publicUser0 = u => ({ id: u.id, username: u.username, name: u.name, role: u.role, canDashboard: u.canDashboard, pending: u.pending });
const owner = req => { if (req.user.role !== 'owner') throw fail(403, 'للمالك فقط'); };

function login(username, password) {
  username = username.toLowerCase();
  const f = failures.get(username);
  if (f && f.until > Date.now()) throw fail(429, 'محاولات كثيرة. حاول بعد دقيقة');
  const miss = message => {
    const n = ((f && f.n) || 0) + 1;
    failures.set(username, { n, until: n >= 5 ? Date.now() + 60000 : 0 });
    return fail(401, message);
  };
  const u = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE AND active = 1').get(username);
  if (!u || !checkPassword(u, password)) throw miss('اسم المستخدم أو كلمة المرور غير صحيحة');
  failures.delete(username);
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(token, u.id, Date.now() + SESSION_DAYS * 86400000);
  return { user: publicUser(u), cookie: cookie(token, SESSION_DAYS * 86400) };
}


return { PASSWORD_RULE, setPassword, makeUser, checkPassword, userCount, publicUser, cookie, currentUser, validPassword, validUsername, PUBLIC, PENDING_OK, publicUser0, owner, login };
};
