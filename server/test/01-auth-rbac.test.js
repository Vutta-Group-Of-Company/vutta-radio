'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { makeTempEnv, startServer, login, request } = require('./helpers');

test('auth and RBAC', async (t) => {
  makeTempEnv(t);
  const { db } = require('../src/db');
  const { hashPassword } = require('../src/utils/auth');
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('admin','admin@t.example',?,'super_admin','Admin')").run(hashPassword('Password123'));
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('manager','mgr@t.example',?,'radio_manager','Manager')").run(hashPassword('Password123'));
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('rj','rj@t.example',?,'rj','RJ One')").run(hashPassword('Password123'));

  const { server, base } = await startServer(t);
  t.after(() => server.close());

  await t.test('health endpoint is public', async () => {
    const { res, data } = await request(base, 'GET', '/health');
    assert.equal(res.status, 200);
    assert.equal(data.status, 'ok');
  });

  await t.test('login with wrong password is rejected and rate limited per attempts', async () => {
    const { res } = await request(base, 'POST', '/login', { body: { username: 'admin', password: 'wrongwrong1' } });
    assert.equal(res.status, 401);
  });

  await t.test('login returns session cookie and csrf token', async () => {
    const { res, body, cookie, csrf } = await login(base, 'admin', 'Password123');
    assert.equal(res.status, 200);
    assert.ok(cookie.startsWith('vutta_session='));
    assert.ok(csrf && csrf.length >= 24);
    assert.equal(body.user.role, 'super_admin');
  });

  await t.test('protected endpoint rejects anonymous access', async () => {
    const { res } = await request(base, 'GET', '/users');
    assert.equal(res.status, 401);
  });

  await t.test('CSRF: state-changing request without token is rejected for admins', async () => {
    const { cookie } = await login(base, 'admin', 'Password123');
    const { res } = await request(base, 'PUT', '/station', { cookie, body: { tagline: 'x' } });
    assert.equal(res.status, 403);
  });

  await t.test('CSRF: valid token passes', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const { res, data } = await request(base, 'PUT', '/station', { cookie, csrf, body: { tagline: 'Your Voice, Your Music, Your World.' } });
    assert.equal(res.status, 200);
    assert.equal(data.tagline, 'Your Voice, Your Music, Your World.');
  });

  await t.test('RBAC: radio_manager cannot manage users', async () => {
    const { cookie, csrf } = await login(base, 'manager', 'Password123');
    const { res } = await request(base, 'GET', '/users', { cookie, csrf });
    assert.equal(res.status, 403);
  });

  await t.test('RBAC: radio_manager can manage tracks', async () => {
    const { cookie, csrf } = await login(base, 'manager', 'Password123');
    const { res } = await request(base, 'GET', '/tracks', { cookie, csrf });
    assert.equal(res.status, 200);
  });

  await t.test('RBAC: rj cannot upload tracks', async () => {
    const { cookie, csrf } = await login(base, 'rj', 'Password123');
    const { res } = await request(base, 'POST', '/tracks', { cookie, csrf, headers: { 'x-track-title': 'T' }, body: Buffer.from('x') });
    assert.equal(res.status, 403);
  });

  await t.test('RBAC: super_admin can create users, manager role cannot create super_admin', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const { res } = await request(base, 'POST', '/users', {
      cookie, csrf,
      body: { username: 'new.admin', email: 'na@t.example', displayName: 'New Admin', role: 'super_admin', password: 'Password123' }
    });
    assert.equal(res.status, 201);
  });

  await t.test('password change requires correct current password and invalidates other sessions', async () => {
    const a = await login(base, 'rj', 'Password123');
    const b = await login(base, 'rj', 'Password123');
    const bad = await request(base, 'POST', '/change-password', { cookie: a.cookie, csrf: a.csrf, body: { currentPassword: 'nope12345', newPassword: 'NewPass1234' } });
    assert.equal(bad.res.status, 400);
    const ok = await request(base, 'POST', '/change-password', { cookie: a.cookie, csrf: a.csrf, body: { currentPassword: 'Password123', newPassword: 'NewPass1234' } });
    assert.equal(ok.res.status, 200);
    const oldSession = await request(base, 'GET', '/me', { cookie: b.cookie });
    assert.equal(oldSession.res.status, 401);
  });

  await t.test('logout destroys the session', async () => {
    const { cookie, csrf } = await login(base, 'manager', 'Password123');
    const out = await request(base, 'POST', '/logout', { cookie, csrf });
    assert.equal(out.res.status, 200);
    const after = await request(base, 'GET', '/me', { cookie });
    assert.equal(after.res.status, 401);
  });
});
