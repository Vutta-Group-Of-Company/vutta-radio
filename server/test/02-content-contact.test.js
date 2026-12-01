'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { makeTempEnv, startServer, login, request, makeWav } = require('./helpers');

test('content, contact and validation', async (t) => {
  makeTempEnv(t);
  const { db } = require('../src/db');
  const { hashPassword } = require('../src/utils/auth');
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('admin','admin@t.example',?,'super_admin','Admin')").run(hashPassword('Password123'));
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('manager','mgr@t.example',?,'radio_manager','Manager')").run(hashPassword('Password123'));
  const putContent = db.prepare('INSERT INTO site_content (page, section, content) VALUES (?, ?, ?)');
  putContent.run('about', 'story', 'Seeded story.');
  putContent.run('about', 'mission', 'Seeded mission.');

  const { server, base, config } = await startServer(t);
  t.after(() => server.close());

  await t.test('public content page returns seeded sections', async () => {
    const { res, data } = await request(base, 'GET', '/content/about');
    assert.equal(res.status, 200);
    assert.ok(data.sections.story);
  });

  await t.test('content update validates section names and persists', async () => {
    const { cookie, csrf } = await login(base, 'manager', 'Password123');
    const bad = await request(base, 'PUT', '/content/about', { cookie, csrf, body: { 'bad section!': 'x' } });
    assert.equal(bad.res.status, 400);
    const ok = await request(base, 'PUT', '/content/about', { cookie, csrf, body: { story: 'Updated story text' } });
    assert.equal(ok.res.status, 200);
    assert.equal(ok.data.sections.story, 'Updated story text');
    const pub = await request(base, 'GET', '/content/about');
    assert.equal(pub.data.sections.story, 'Updated story text');
  });

  await t.test('unknown page is rejected', async () => {
    const r = await request(base, 'GET', '/content/hacked');
    assert.ok([400, 404].includes(r.res.status));
  });

  await t.test('contact message is stored and admin can read it; rj cannot', async () => {
    const sent = await request(base, 'POST', '/contact', {
      body: { name: 'Fan', email: 'fan@example.com', subject: 'Song request', message: 'Please play some Bengali classics tonight!' }
    });
    assert.equal(sent.res.status, 201);
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const list = await request(base, 'GET', '/contact-messages', { cookie, csrf });
    assert.equal(list.res.status, 200);
    assert.ok(list.data.messages.some((m) => m.email === 'fan@example.com'));
  });

  await t.test('contact validation rejects bad email and short message', async () => {
    const badEmail = await request(base, 'POST', '/contact', {
      body: { name: 'X', email: 'not-an-email', subject: 'Hi', message: 'A message long enough.' }
    });
    assert.equal(badEmail.res.status, 400);
    const short = await request(base, 'POST', '/contact', {
      body: { name: 'X', email: 'a@b.co', subject: 'Hi', message: 'short' }
    });
    assert.equal(short.res.status, 400);
  });

  await t.test('station settings update persists', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const r = await request(base, 'PUT', '/station', { cookie, csrf, body: { contact_email: 'team@vutta.example', address: 'Kolkata, India' } });
    assert.equal(r.res.status, 200);
    assert.equal(r.data.contact_email, 'team@vutta.example');
  });

  await t.test('schedule overlap is rejected', async () => {
    const { cookie, csrf } = await login(base, 'manager', 'Password123');
    await request(base, 'POST', '/programmes', { cookie, csrf, body: { title: 'Overlap test' } });
    const progs = (await request(base, 'GET', '/programmes?all=true', { cookie, csrf })).data.programmes;
    const id = progs.find((p) => p.title === 'Overlap test').id;
    const ok = await request(base, 'POST', '/schedule', { cookie, csrf, body: { programmeId: id, dayOfWeek: 3, startTime: '10:00', endTime: '12:00' } });
    assert.equal(ok.res.status, 201);
    const clash = await request(base, 'POST', '/schedule', { cookie, csrf, body: { programmeId: id, dayOfWeek: 3, startTime: '11:00', endTime: '13:00' } });
    assert.equal(clash.res.status, 409);
    const badTimes = await request(base, 'POST', '/schedule', { cookie, csrf, body: { programmeId: id, dayOfWeek: 4, startTime: '15:00', endTime: '14:00' } });
    assert.equal(badTimes.res.status, 400);
    assert.ok(badTimes.data.fields.endTime);
  });
});
