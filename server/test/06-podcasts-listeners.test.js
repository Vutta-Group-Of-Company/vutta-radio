'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { makeTempEnv, startServer, login, request } = require('./helpers');

test('podcasts and listener events', async (t) => {
  makeTempEnv(t);
  const { db } = require('../src/db');
  const { hashPassword } = require('../src/utils/auth');
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('admin','admin@t.example',?,'super_admin','Admin')").run(hashPassword('Password123'));
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('rj','rj@t.example',?,'rj','RJ')").run(hashPassword('Password123'));

  const { server, base } = await startServer(t);
  t.after(() => server.close());

  await t.test('podcast CRUD lifecycle with publish visibility', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const created = await request(base, 'POST', '/podcasts', { cookie, csrf, body: {
      title: 'Evening Adda #1', description: 'Bangla gossip episode', audioUrl: 'https://cdn.example.test/ep1.mp3',
      durationSeconds: 1800, episodeNumber: 1, language: 'bn', published: true
    } });
    assert.equal(created.res.status, 201);

    const draft = await request(base, 'POST', '/podcasts', { cookie, csrf, body: {
      title: 'Unpublished Draft', audioUrl: 'https://cdn.example.test/ep2.mp3'
    } });
    assert.equal(draft.res.status, 201);

    const anonList = await request(base, 'GET', '/podcasts');
    assert.equal(anonList.res.status, 200);
    assert.equal(anonList.data.podcasts.length, 1);
    assert.equal(anonList.data.podcasts[0].title, 'Evening Adda #1');

    const anonDetail = await request(base, 'GET', `/podcasts/${draft.data.id}`);
    assert.equal(anonDetail.res.status, 404);

    const adminList = await request(base, 'GET', '/podcasts?all=true', { cookie, csrf });
    assert.equal(adminList.data.podcasts.length, 2);

    const patched = await request(base, 'PATCH', `/podcasts/${draft.data.id}`, { cookie, csrf, body: { published: true } });
    assert.equal(patched.res.status, 200);
    assert.equal((await request(base, 'GET', '/podcasts')).data.podcasts.length, 2);

    const invalid = await request(base, 'POST', '/podcasts', { cookie, csrf, body: { title: 'Bad', audioUrl: 'not-a-url' } });
    assert.equal(invalid.res.status, 400);

    const deleted = await request(base, 'DELETE', `/podcasts/${draft.data.id}`, { cookie, csrf });
    assert.equal(deleted.res.status, 200);
  });

  await t.test('rj role cannot create podcasts', async () => {
    const { cookie, csrf } = await login(base, 'rj', 'Password123');
    const r = await request(base, 'POST', '/podcasts', { cookie, csrf, body: { title: 'Nope', audioUrl: 'https://x.example.test/a.mp3' } });
    assert.equal(r.res.status, 403);
  });

  await t.test('slug conflicts return 409', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const dup = await request(base, 'POST', '/podcasts', { cookie, csrf, body: { title: 'Evening Adda 1', slug: 'evening-adda-1', audioUrl: 'https://cdn.example.test/ep9.mp3' } });
    assert.equal(dup.res.status, 409);
  });

  await t.test('listener ping and aggregation', async () => {
    for (let i = 0; i < 3; i++) {
      const r = await request(base, 'POST', '/listeners', { body: { mount: '/autodj', event: 'connect' }, headers: { 'X-Forwarded-For': `10.1.1.${i}`, 'user-agent': 'ua' } });
      assert.equal(r.res.status, 201);
    }
    const disc = await request(base, 'POST', '/listeners', { body: { event: 'disconnect' }, headers: { 'X-Forwarded-For': '10.1.1.2', 'user-agent': 'ua' } });
    assert.equal(disc.res.status, 201);

    const badMount = await request(base, 'POST', '/listeners', { body: { mount: 'bad mount!' } });
    assert.equal(badMount.res.status, 400);

    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const stats = await request(base, 'GET', '/listeners', { cookie, csrf });
    assert.equal(stats.res.status, 200);
    assert.equal(stats.data.connects24h, 3);
    assert.equal(stats.data.currentListeners, 2);
    assert.equal(Array.isArray(stats.data.daily), true);

    const anon = await request(base, 'GET', '/listeners');
    assert.equal(anon.res.status, 401);
  });
});
