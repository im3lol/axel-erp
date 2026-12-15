const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtemp, readdir, rm, mkdir } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const http = require('node:http');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

test('HTTP authentication, permissions, imports, backups and persistence', { timeout: 30000 }, async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'axel-integration-'));
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  let child;
  let logs = '';
  const remote = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/token') return res.end(JSON.stringify({ access_token: 'test-token' }));
    if (req.url === '/sellers/v1/marketplaceParticipations') return res.end(JSON.stringify({ payload: [] }));
    if (req.url.startsWith('/v4/spreadsheets/')) {
      const header = Array(29).fill('');
      Object.assign(header, { 2: 'fnsku', 4: 'sku sahl new amazon', 5: 'asin', 7: 'quantity', 15: 'office price', 16: 'amazon selling price', 28: 'acount' });
      return res.end(JSON.stringify({ values: [header] }));
    }
    res.writeHead(404); res.end('{}');
  });
  remote.listen(0, '127.0.0.1');
  await once(remote, 'listening');
  const remoteURL = `http://127.0.0.1:${remote.address().port}`;
  const stop = async () => {
    if (!child || child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
  };
  t.after(async () => { await stop(); await new Promise(resolve => remote.close(resolve)); await rm(root, { recursive: true, force: true }); });
  const start = async () => {
    child = spawn(process.execPath, ['src/index.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: path.join(root, 'data'), BACKUP_DIR: path.join(root, 'backups'), AMAZON_KEYS: path.join(root, 'missing.json'), GOOGLE_KEY: path.join(root, 'google-missing.json'), AUTO_SYNC: '0', BACKUPS_ENABLED: '1', LWA_ENDPOINT: remoteURL + '/token', SPAPI_ENDPOINT: remoteURL, GOOGLE_TOKEN_URL: remoteURL + '/token', GOOGLE_SHEETS_API: remoteURL },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', b => { logs += b; });
    child.stderr.on('data', b => { logs += b; });
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok) return; } catch {}
      if (child.exitCode !== null) throw new Error(logs);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Server did not start: ' + logs);
  };
  let cookie = '';
  const request = async (url, body, auth = cookie) => {
    const response = await fetch(`http://127.0.0.1:${port}${url}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: auth },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, data: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
  };
  await start();
  assert.equal((await request('/api/users')).status, 401);
  assert.equal((await request('/api/me')).data.needsSetup, true);
  const owner = await request('/api/register', { username: 'owner', name: 'Owner', password: 'ExamplePassword!123' });
  assert.equal(owner.status, 200);
  cookie = owner.cookie;
  assert.equal((await request('/api/setup', {})).status, 403);
  assert.equal((await request('/api/admin', undefined, '')).status, 401);
  const signup = await request('/api/register', { username: 'requested', password: 'RequestedPassword!123', role: 'owner', active: true });
  assert.equal(signup.data.pendingApproval, true);
  assert.equal((await request('/api/login', { username: 'requested', password: 'RequestedPassword!123' }, '')).status, 401);
  const pending = (await request('/api/users')).data.rows.find(u => u.username === 'requested');
  assert.equal(pending.active, false);
  assert.equal(pending.role, 'member');
  assert.equal((await request('/api/users/update', { id: pending.id, active: true })).status, 200);
  assert.equal((await request('/api/login', { username: 'requested', password: 'RequestedPassword!123' }, '')).status, 200);
  assert.equal((await request('/api/register', { username: 'OWNER', password: 'AnotherPassword!123' })).status, 400);
  assert.equal((await request('/api/users', { username: 'member', password: 'TemporaryPassword!123' })).status, 200);
  assert.equal((await request('/api/products', { sku: 'TEST-1', name: 'Test', account: 'Axel', quantity: 5, cost: 10, price: 25 })).status, 200);
  const upload = { account:'Axel', filename: 'orders.tsv', text: 'amazon-order-id\tpurchase-date\tsku\tquantity\titem-price\torder-status\nTEST-ORDER\t2026-10-01\tTEST-1\t2\t50\tShipped' };
  assert.equal((await request('/api/upload', upload)).data.added, 1);
  assert.equal((await request('/api/upload', upload)).data.unchanged, 1);
  const notices=await request('/api/notifications');
  assert.equal(notices.data.unread,1);
  assert.equal((await request('/api/notifications/read',{all:true,id:notices.data.latestId})).status,200);
  assert.equal((await request('/api/notifications')).data.unread,0);
  assert.equal((await request('/api/view?name=inventory')).data.rows.length, 1);
  const member = await request('/api/login', { username: 'member', password: 'TemporaryPassword!123' }, '');
  assert.equal((await request('/api/users', undefined, member.cookie)).status, 403);
  assert.equal((await request('/api/password', { old: 'TemporaryPassword!123', new: 'UpdatedPassword!123' }, member.cookie)).status, 200);
  assert.equal((await request('/api/dashboard?from=2026-10-01&to=2026-10-31', undefined, member.cookie)).status, 403);
  assert.equal((await request('/api/notifications',undefined,member.cookie)).data.unread,1);
  for (const url of ['/api/admin/amazon', '/api/admin/google', '/api/admin/amazon/test', '/api/admin/google/test', '/api/admin/backup']) assert.equal((await request(url, {}, member.cookie)).status, 403);
  assert.equal((await request('/api/admin', undefined, member.cookie)).status, 403);
  assert.equal((await request('/api/sync')).data.accounts.length, 0);
  const amazon = { name: 'Axel', clientId: 'amzn1.application-oa2-client.TEST', clientSecret: 'SECRET-for-test-only-123456789012345', refreshToken: 'Atzr|TEST-REFRESH' };
  assert.equal((await request('/api/admin/amazon', amazon)).status, 200);
  assert.equal((await request('/api/admin/amazon', { name: 'Axel', clientId: '', clientSecret: '', refreshToken: '' })).status, 200);
  assert.equal((await request('/api/admin/amazon/test', { name: 'Axel' })).status, 200);
  const privateKey = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });
  assert.equal((await request('/api/admin/google', { sheetId: 'https://docs.google.com/spreadsheets/d/test-sheet-123456/edit', tab: 'Master sheet 1.0', serviceAccount: { type: 'service_account', client_email: 'test@example.invalid', private_key: privateKey } })).status, 200);
  assert.equal((await request('/api/admin/google/test', {})).status, 200);
  const admin = await request('/api/admin');
  assert.equal(admin.data.google.sheetId, 'test-sheet-123456');
  for (const secret of [amazon.clientSecret, amazon.refreshToken, privateKey]) assert.ok(!JSON.stringify(admin.data).includes(secret));
  await stop();
  const database = new DatabaseSync(path.join(root, 'data', 'app.db'), { readOnly: true });
  try { for (const row of database.prepare('SELECT value FROM settings').all()) assert.ok(!row.value.includes(amazon.clientSecret) && !row.value.includes('PRIVATE KEY')); } finally { database.close(); }
  assert.ok((await readdir(path.join(root, 'backups'))).some(f => f.endsWith('.db')));
  await start();
  assert.equal((await request('/api/me')).data.needsSetup, false);
  assert.equal((await request('/api/view?name=inventory')).data.rows[0].sku, 'TEST-1');
  assert.equal((await request('/api/view?name=orders')).data.rows.length, 1);
  assert.equal((await request('/api/data-status')).data.accounts.find(a=>a.account==='Axel').counts.find(r=>r.kind==='orders').count,1);
  assert.equal((await request('/api/notifications')).data.rows.find(r=>r.id===notices.data.latestId).is_read,true);
  assert.equal((await request('/api/admin')).data.amazon.find(a => a.name === 'Axel').ready, true);
  assert.equal((await request('/api/admin')).data.google.configured, true);
  assert.equal((await request('/api/admin/google', { disconnect: true })).status, 200);
  assert.equal((await request('/api/admin/amazon', { name: 'Axel', disconnect: true })).status, 200);
  assert.equal((await request('/api/admin')).data.google.enabled, false);
  assert.equal((await request('/api/admin')).data.amazon.find(a => a.name === 'Axel').ready, false);
});
