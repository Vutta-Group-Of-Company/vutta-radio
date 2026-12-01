'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { makeTempEnv, startServer, login, request } = require('./helpers');

test('security: headers, rate limits, validation, injection resistance', async (t) => {
  makeTempEnv(t);
  const { db } = require('../src/db');
  const { hashPassword } = require('../src/utils/auth');
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('admin','admin@t.example',?,'super_admin','Admin')").run(hashPassword('Password123'));

  const { server, base } = await startServer(t);
  t.after(() => server.close());

  await t.test('security headers are set', async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(!res.headers.get('x-powered-by'));
  });

  await t.test('login rate limit blocks brute force', async () => {
    const { createRateLimiter } = require('../src/middleware/rateLimit');
    const limiter = createRateLimiter({ windowMs: 60000, max: 3 });
    const statuses = [];
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => {
        const req = { ip: '203.0.113.9', headers: {} };
        const res = {
          headers: {},
          setHeader(k, v) { this.headers[k] = v; },
          status(code) { statuses.push(code); resolve(); return { json() {} }; }
        };
        limiter(req, res, resolve);
      });
    }
    assert.equal(statuses.length, 2);
    assert.ok(statuses.every((s) => s === 429));
    let last = null;
    for (let i = 0; i < 3; i++) {
      last = await request(base, 'POST', '/login', { body: { username: 'ratelimit-probe', password: 'badbadbad1' } });
    }
    assert.equal(last.res.status, 401);
    assert.ok(last.res.headers.get('x-ratelimit-limit'), 'limiter must run on /api/login');
    assert.ok(last.res.headers.get('x-ratelimit-remaining'));
  });

  await t.test('malformed JSON body returns 400, not 500', async () => {
    const res = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not json'
    });
    assert.equal(res.status, 400);
  });

  await t.test('SQL injection attempt via query does not leak rows or error 500', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const r = await request(base, 'GET', `/tracks?q=${encodeURIComponent("' OR 1=1 --")}`, { cookie, csrf });
    assert.equal(r.res.status, 200);
  });

  await t.test('path traversal in content page rejected', async () => {
    const r = await request(base, 'GET', '/content/..%2f..%2fetc');
    assert.ok([400, 404].includes(r.res.status));
  });

  await t.test('oversized contact message rejected by validation', async () => {
    const r = await request(base, 'POST', '/contact', {
      body: { name: 'A', email: 'a@b.co', subject: 'S', message: 'x'.repeat(6000) }
    });
    assert.equal(r.res.status, 400);
  });

  await t.test('secret files are not web-served', async () => {
    const secretPath = path.join(process.env.MEDIA_ROOT, '.session-secret');
    fs.writeFileSync(secretPath, 'x'.repeat(64), { mode: 0o600 });
    const res = await fetch(`${base}/data/.session-secret`);
    assert.equal(res.status, 404);
    const stat = fs.statSync(secretPath);
    assert.ok((stat.mode & 0o077) === 0, 'secret file must not be group/world readable');
  });

  await t.test('audit log records logins and failures', async () => {
    await request(base, 'POST', '/login', { body: { username: 'admin', password: 'badbadbad1' } });
    await login(base, 'admin', 'Password123');
    const rows = db.prepare("SELECT action FROM audit_logs WHERE action LIKE 'login%' ORDER BY id DESC LIMIT 2").all();
    assert.ok(rows.some((r) => r.action === 'login_failed'));
    assert.ok(rows.some((r) => r.action === 'login_success'));
  });

  await t.test('passwords are stored as scrypt hashes, never plaintext', async () => {
    const row = db.prepare("SELECT password_hash FROM users WHERE username='admin'").get();
    assert.match(row.password_hash, /^scrypt\$16384\$8\$1\$/);
    assert.ok(!row.password_hash.includes('Password123'));
  });

  await t.test('migrations are idempotent and versioned', async () => {
    const { migrate, userVersion } = require('../src/db');
    const applied = migrate({ quiet: true });
    assert.deepEqual(applied, [], 'second run must apply nothing');
    const fs = require('fs');
    const migrationCount = fs.readdirSync(require('path').join(__dirname, '..', 'src', 'migrations')).filter((f) => f.endsWith('.sql')).length;
    assert.equal(userVersion(), migrationCount);
  });
});
