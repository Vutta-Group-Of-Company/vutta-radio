import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, Client, bootstrapAdmin } from './helpers.js';

async function setup() {
  const env = makeEnv();
  const admin = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  return { env, admin };
}

test('CSRF: state-changing requests without or with wrong token are rejected', async () => {
  const { env, admin } = await setup();
  const rogue = new Client(env);
  rogue.cookie = admin.cookie;
  const noToken = await rogue.post('/api/programs', { title: 'Hijack FM' });
  assert.equal(noToken.status, 403);
  assert.equal(noToken.data.error, 'csrf_failed');
  const wrongToken = await rogue.post('/api/programs', { title: 'Hijack FM' }, { 'X-CSRF-Token': 'deadbeef' });
  assert.equal(wrongToken.status, 403);
  assert.equal((await admin.get('/api/programs')).data.programmes.length, 0);
});

test('CSRF: correct token passes', async () => {
  const { admin } = await setup();
  const ok = await admin.post('/api/programs', { title: 'Valid Show' });
  assert.equal(ok.status, 201);
});

test('CORS: allowed origin gets credentials-enabled headers', async () => {
  const { env } = await setup();
  const c = new Client(env);
  const r = await c.get('/api/health', { Origin: 'https://vuttaradio.pages.dev' });
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://vuttaradio.pages.dev');
  assert.equal(r.headers.get('Access-Control-Allow-Credentials'), 'true');
  const preflight = await c.req('OPTIONS', '/api/health', undefined, {
    Origin: 'https://vuttaradio.pages.dev',
    'Access-Control-Request-Method': 'POST'
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
});

test('CORS: disallowed origin gets no CORS grant; security headers present', async () => {
  const { env } = await setup();
  const c = new Client(env);
  const r = await c.get('/api/health', { Origin: 'https://evil.example' });
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(r.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
});

test('404 and 405 handling', async () => {
  const { env } = await setup();
  const c = new Client(env);
  assert.equal((await c.get('/api/nope')).status, 404);
  assert.equal((await c.del('/api/health')).status, 405);
});

test('contact form: public submission, validation, rate limit, admin workflow', async () => {
  const { env, admin } = await setup();
  const visitor = new Client(env, { ip: '88.8.8.8' });
  for (let i = 0; i < 5; i++) {
    const r = await visitor.post('/api/contact', {
      name: `Visitor ${i}`, email: `v${i}@example.test`, subject: `Hello ${i}`, message: 'I love the Bengali evening show, keep it up!'
    });
    assert.equal(r.status, 201, `submission ${i}`);
  }
  const sixth = await visitor.post('/api/contact', {
    name: 'Spammer', email: 'spam@example.test', subject: 'Spam', message: 'Buy my product please please please'
  });
  assert.equal(sixth.status, 429);

  const badEmail = await new Client(env, { ip: '88.8.8.9' }).post('/api/contact', {
    name: 'X', email: 'not-an-email', subject: 'Hi', message: 'A sufficiently long message here'
  });
  assert.equal(badEmail.status, 400);

  const list = await admin.get('/api/contact');
  assert.equal(list.data.messages.length, 5);
  assert.equal(list.data.counts.find((c) => c.status === 'new').n, 5);
  const id = list.data.messages[0].id;
  assert.equal((await admin.put(`/api/contact/${id}`, { status: 'read' })).status, 200);
  assert.equal((await admin.get('/api/contact?status=read')).data.messages.length, 1);
  assert.equal((await admin.del(`/api/contact/${id}`)).status, 200);
  assert.equal((await new Client(env).get('/api/contact')).status, 401);
});

test('settings: public subset, admin update, validation', async () => {
  const { env, admin } = await setup();
  await admin.put('/api/settings', { station_name: 'VUTTA Radio', tagline: 'Your Voice, Your Music, Your World.', internal_secret_key: 'should-be-stored' });
  const pub = await new Client(env).get('/api/settings');
  assert.equal(pub.data.settings.station_name, 'VUTTA Radio');
  assert.equal(pub.data.settings.internal_secret_key, undefined);
  const badKey = await admin.put('/api/settings', { 'bad key!': 'x' });
  assert.equal(badKey.status, 400);
  const forbidden = await new Client(env).put('/api/settings', { station_name: 'Hacked' });
  assert.equal(forbidden.status, 401);
});

test('site content: update and read', async () => {
  const { env, admin } = await setup();
  const put = await admin.put('/api/content/about', { mission: 'Voice of the people', history: 'Founded 2026' });
  assert.equal(put.status, 200);
  const get = await new Client(env).get('/api/content/about');
  assert.equal(get.data.sections.mission, 'Voice of the people');
  assert.equal((await admin.put('/api/content/about', { 'BAD SECTION!': 'x' })).status, 400);
});

test('backup export and restore round-trip', async () => {
  const { env, admin } = await setup();
  await admin.post('/api/programs', { title: 'Show A' });
  await admin.post('/api/rjs', { name: 'RJ X' });
  const backup = await admin.get('/api/admin/backup');
  assert.equal(backup.status, 200);
  assert.match(backup.headers.get('Content-Disposition'), /attachment/);
  const payload = JSON.parse(backup.text);
  assert.equal(payload.format, 'vutta-radio-backup');
  assert.ok(payload.tables.programmes.length >= 1);
  assert.ok(payload.tables.presenters.length >= 1);

  const restored = await admin.post('/api/admin/restore', payload);
  assert.equal(restored.status, 200);
  assert.equal(restored.data.restored.programmes, payload.tables.programmes.length);

  const evil = { format: 'vutta-radio-backup', tables: { programmes: [{ id: 1, title: 'T', evil_column: 'x' }] } };
  const reject = await admin.post('/api/admin/restore', evil);
  assert.equal(reject.status, 400);

  const notBackup = await admin.post('/api/admin/restore', { format: 'other' });
  assert.equal(notBackup.status, 400);
});

test('audit log records admin actions', async () => {
  const { env, admin } = await setup();
  await admin.post('/api/programs', { title: 'Audited Show' });
  const logs = await admin.get('/api/admin/logs?kind=audit');
  assert.ok(logs.data.entries.some((e) => e.action === 'programme_create'));
  const sys = await admin.get('/api/admin/logs?kind=system');
  assert.equal(Array.isArray(sys.data.entries), true);
  assert.equal((await new Client(env).get('/api/admin/logs')).status, 401);
});

test('admin stats endpoint aggregates counts', async () => {
  const { env, admin } = await setup();
  await admin.post('/api/programs', { title: 'Show S' });
  const stats = await admin.get('/api/admin/stats');
  assert.equal(stats.status, 200);
  assert.ok(stats.data.programmes >= 1);
  assert.ok(typeof stats.data.listener_connects_24h === 'number');
});

test('bootstrap endpoint is rate limited', async () => {
  const env = makeEnv();
  const c = new Client(env, { ip: '99.9.9.9' });
  for (let i = 0; i < 6; i++) {
    await c.post('/api/auth/bootstrap', { username: `x${i}`, email: `x${i}@y.test`, password: 'Whatever#12345' });
  }
  const last = await c.post('/api/auth/bootstrap', { username: 'x99', email: 'x99@y.test', password: 'Whatever#12345' });
  assert.equal(last.status, 429);
});
