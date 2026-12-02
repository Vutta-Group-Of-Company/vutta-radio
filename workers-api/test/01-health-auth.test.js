import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, Client, bootstrapAdmin } from './helpers.js';

test('GET /api/health returns ok without authentication', async () => {
  const env = makeEnv();
  const c = new Client(env);
  const r = await c.get('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.database, 'ok');
});

test('bootstrap creates the first super_admin exactly once', async () => {
  const env = makeEnv();
  const c = await bootstrapAdmin(env);
  const me = await c.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.role, 'super_admin');
  assert.ok(me.data.csrf_token);

  const second = new Client(env);
  const again = await second.post('/api/auth/bootstrap', {
    username: 'attacker', email: 'a@b.co', password: 'Whatever#12345'
  });
  assert.equal(again.status, 403);
  assert.equal(again.data.error, 'already_initialized');
});

test('bootstrap rejects weak passwords and bad usernames', async () => {
  const env = makeEnv();
  const c = new Client(env);
  const weak = await c.post('/api/auth/bootstrap', { username: 'root.admin', email: 'r@v.in', password: 'short#1' });
  assert.equal(weak.status, 400);
  const badName = await c.post('/api/auth/bootstrap', { username: 'bad name!', email: 'r@v.in', password: 'GoodPass#12345' });
  assert.equal(badName.status, 400);
  const badMail = await c.post('/api/auth/bootstrap', { username: 'root.admin', email: 'nope', password: 'GoodPass#12345' });
  assert.equal(badMail.status, 400);
});

test('login success returns session cookie and csrf token', async () => {
  const env = makeEnv();
  await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const c = new Client(env);
  const r = await c.login('admin', 'Str0ngPass#2026');
  assert.equal(r.status, 200);
  assert.equal(r.data.user.username, 'admin');
  assert.ok(r.data.csrf_token);
  assert.match(r.headers.get('Set-Cookie'), /HttpOnly/);
  assert.match(r.headers.get('Set-Cookie'), /SameSite=None/);
});

test('login with wrong password is rejected and leaks nothing', async () => {
  const env = makeEnv();
  await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const c = new Client(env);
  const r = await c.post('/api/auth/login', { username: 'admin', password: 'WrongPass#2026' });
  assert.equal(r.status, 401);
  assert.equal(r.data.error, 'invalid_credentials');
});

test('login is rate limited after 10 attempts', async () => {
  const env = makeEnv();
  await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const c = new Client(env, { ip: '172.16.0.9' });
  let last;
  for (let i = 0; i < 11; i++) {
    last = await c.post('/api/auth/login', { username: 'admin', password: 'WrongPass#2026' });
  }
  assert.equal(last.status, 429);
  assert.equal(last.data.error, 'rate_limited');
});

test('login by email works too', async () => {
  const env = makeEnv();
  await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const c = new Client(env);
  const r = await c.login('root@vuttaradio.in', 'Str0ngPass#2026');
  assert.equal(r.status, 200);
});

test('logout invalidates the session', async () => {
  const env = makeEnv();
  const c = await bootstrapAdmin(env);
  const out = await c.post('/api/auth/logout', {});
  assert.equal(out.status, 200);
  const me = await c.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user, null);
});

test('change-password requires the correct current password', async () => {
  const env = makeEnv();
  const c = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const bad = await c.post('/api/auth/change-password', { current_password: 'Nope#12345678', new_password: 'NewPass#202699' });
  assert.equal(bad.status, 401);
  const good = await c.post('/api/auth/change-password', { current_password: 'Str0ngPass#2026', new_password: 'NewPass#202699' });
  assert.equal(good.status, 200);
  const fresh = new Client(env);
  assert.equal((await fresh.login('admin', 'NewPass#202699')).status, 200);
});

test('unauthenticated access to protected endpoints returns 401', async () => {
  const env = makeEnv();
  const c = new Client(env);
  for (const path of ['/api/users', '/api/admin/stats', '/api/admin/logs']) {
    const r = await c.get(path);
    assert.equal(r.status, 401, path);
  }
});
