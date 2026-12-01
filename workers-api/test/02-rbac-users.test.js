import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, Client, bootstrapAdmin } from './helpers.js';

async function setup() {
  const env = makeEnv();
  const admin = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  return { env, admin };
}

test('super_admin can create users of any role; only super_admin can create super_admin', async () => {
  const { env, admin } = await setup();
  const rj = await admin.post('/api/users', {
    username: 'rj.arjun', email: 'arjun@vuttaradio.in', password: 'RjPass#2026xyz', role: 'rj', display_name: 'RJ Arjun'
  });
  assert.equal(rj.status, 201);
  assert.equal(rj.data.user.role, 'rj');

  const mgr = await admin.post('/api/users', {
    username: 'manager', email: 'mgr@vuttaradio.in', password: 'MgrPass#2026xy', role: 'radio_manager'
  });
  assert.equal(mgr.status, 201);

  const asRj = new Client(env);
  await asRj.login('rj.arjun', 'RjPass#2026xyz');
  const forbidden = await asRj.post('/api/users', {
    username: 'evil', email: 'e@vuttaradio.in', password: 'EvilPass#2026x', role: 'administrator'
  });
  assert.equal(forbidden.status, 403);

  const asMgr = new Client(env);
  await asMgr.login('manager', 'MgrPass#2026xy');
  assert.equal((await asMgr.get('/api/users')).status, 403);
});

test('duplicate username or email is rejected with 409', async () => {
  const { admin } = await setup();
  const original = await admin.post('/api/users', {
    username: 'rj.arjun', email: 'arjun@vuttaradio.in', password: 'RjPass#2026xyz', role: 'rj'
  });
  assert.equal(original.status, 201);
  const dup = await admin.post('/api/users', {
    username: 'RJ.ARJUN', email: 'other@vuttaradio.in', password: 'RjPass#2026xyz', role: 'rj'
  });
  assert.equal(dup.status, 409);
});

test('users can be updated; last super_admin is protected', async () => {
  const { env, admin } = await setup();
  await admin.post('/api/users', { username: 'rj.nab', email: 'nab@vuttaradio.in', password: 'RjPass#2026xyz', role: 'rj' });
  const list = await admin.get('/api/users');
  const nab = list.data.users.find((u) => u.username === 'rj.nab');
  const upd = await admin.put(`/api/users/${nab.id}`, { display_name: 'RJ Nabin', is_active: false });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.user.is_active, false);

  const me = await admin.get('/api/auth/me');
  const meId = me.data.user.id;
  const demote = await admin.put(`/api/users/${meId}`, { role: 'radio_manager' });
  assert.equal(demote.status, 409);
  const deactivate = await admin.put(`/api/users/${meId}`, { is_active: false });
  assert.equal(deactivate.status, 409);
  const del = await admin.del(`/api/users/${meId}`);
  assert.equal(del.status, 409);
});

test('deactivated user cannot log in', async () => {
  const { env, admin } = await setup();
  await admin.post('/api/users', { username: 'rj.off', email: 'off@vuttaradio.in', password: 'RjPass#2026xyz', role: 'rj' });
  const list = await admin.get('/api/users');
  const off = list.data.users.find((u) => u.username === 'rj.off');
  await admin.put(`/api/users/${off.id}`, { is_active: false });
  const c = new Client(env);
  const r = await c.login('rj.off', 'RjPass#2026xyz');
  assert.equal(r.status, 401);
});

test('reset-password invalidates existing sessions', async () => {
  const { env, admin } = await setup();
  await admin.post('/api/users', { username: 'rj.reset', email: 'reset@vuttaradio.in', password: 'RjPass#2026xyz', role: 'rj' });
  const list = await admin.get('/api/users');
  const target = list.data.users.find((u) => u.username === 'rj.reset');
  const rjClient = new Client(env);
  await rjClient.login('rj.reset', 'RjPass#2026xyz');
  assert.equal((await rjClient.get('/api/auth/me')).data.user.username, 'rj.reset');

  const reset = await admin.post(`/api/users/${target.id}/reset-password`, { password: 'BrandNew#2026pw' });
  assert.equal(reset.status, 200);
  assert.equal((await rjClient.get('/api/auth/me')).data.user, null);
  const relogin = new Client(env);
  assert.equal((await relogin.login('rj.reset', 'BrandNew#2026pw')).status, 200);
});

test('user deletion works for non-last-admin', async () => {
  const { admin } = await setup();
  await admin.post('/api/users', { username: 'temp.user', email: 'temp@vuttaradio.in', password: 'TempPass#2026x', role: 'rj' });
  const list = await admin.get('/api/users');
  const temp = list.data.users.find((u) => u.username === 'temp.user');
  assert.equal((await admin.del(`/api/users/${temp.id}`)).status, 200);
  assert.equal((await admin.get('/api/users')).data.users.some((u) => u.username === 'temp.user'), false);
});
