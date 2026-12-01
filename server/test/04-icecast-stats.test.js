'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { makeTempEnv, startServer, login, request } = require('./helpers');
const { parseIcecastStatus, nowPlayingFromStatus } = require('../src/services/icecast');

const FIXTURE_PORT = 18111;
process.env.ICECAST_HOST = '127.0.0.1';
process.env.ICECAST_PORT = String(FIXTURE_PORT);

test('icecast status client, now-playing and stats', async (t) => {
  makeTempEnv(t);
  const { db } = require('../src/db');
  const { hashPassword } = require('../src/utils/auth');
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('admin','admin@t.example',?,'super_admin','Admin')").run(hashPassword('Password123'));

  const { server, base } = await startServer(t);
  t.after(() => server.close());

  await t.test('parseIcecastStatus handles single-source and multi-source payloads', () => {
    const single = parseIcecastStatus({ icestats: { source: { mount: '/live', title: 'T', artist: 'A', listeners: 5 } } });
    assert.equal(single.online, true);
    assert.equal(single.mounts.length, 1);
    assert.equal(single.mounts[0].listeners, 5);
    const multi = parseIcecastStatus({ icestats: { source: [{ mount: '/live', listeners: 2 }, { mount: '/autodj', title: 'X', listeners: 3 }] } });
    assert.equal(multi.mounts.length, 2);
    assert.equal(parseIcecastStatus({}).online, false);
  });

  await t.test('nowPlayingFromStatus prefers live mount when present', () => {
    const status = { online: true, mounts: [
      { mount: '/autodj', title: 'Song A', artist: 'DJ', listeners: 7 },
      { mount: '/live', title: 'Live Show', artist: 'RJ', listeners: 2 }
    ] };
    const np = nowPlayingFromStatus(status);
    assert.equal(np.isLive, true);
    assert.equal(np.title, 'Live Show');
    assert.equal(np.listeners, 9);
  });

  await t.test('/now-playing reports honest offline state when Icecast is down', async () => {
    const r = await request(base, 'GET', '/now-playing');
    assert.equal(r.res.status, 200);
    assert.equal(r.data.online, false);
    assert.ok(r.data.notice);
  });

  await t.test('/now-playing shows live metadata when Icecast serves status-json', async () => {
    const icecast = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ icestats: { source: [
        { mount: '/autodj', title: 'Rotation Song', artist: 'AutoDJ', listeners: 3 },
        { mount: '/live', title: 'Evening Waves', artist: 'RJ Demo', listeners: 11 }
      ] } }));
    });
    await new Promise((r) => icecast.listen(FIXTURE_PORT, '127.0.0.1', r));
    const { fetchIcecastStatus } = require('../src/services/icecast');
    const status = await fetchIcecastStatus();
    assert.equal(status.online, true);
    const np = nowPlayingFromStatus(status);
    assert.equal(np.isLive, true);
    assert.equal(np.title, 'Evening Waves');
    icecast.close();
  });

  await t.test('listener stats endpoints work for managers', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const snap = await request(base, 'POST', '/stats/snapshot', { cookie, csrf });
    assert.equal(snap.res.status, 200);
    const hist = await request(base, 'GET', '/stats/history?hours=24', { cookie, csrf });
    assert.equal(hist.res.status, 200);
    const cur = await request(base, 'GET', '/stats/listeners', { cookie, csrf });
    assert.equal(cur.res.status, 200);
    assert.ok('peakListeners' in cur.data);
  });

  await t.test('autodj command whitelist rejects arbitrary commands', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const r = await request(base, 'POST', '/autodj/command', { cookie, csrf, body: { command: 'exit' } });
    assert.equal(r.res.status, 400);
    const r2 = await request(base, 'POST', '/autodj/command', { cookie, csrf, body: { command: 'autodj.skip' } });
    assert.equal(r2.res.status, 502);
    assert.match(r2.data.error, /Cannot reach Liquidsoap telnet/);
  });

  await t.test('backup creation produces db + meta + content files', async () => {
    const { cookie, csrf } = await login(base, 'admin', 'Password123');
    const r = await request(base, 'POST', '/backups', { cookie, csrf, body: { label: 'test-run' } });
    assert.equal(r.res.status, 201);
    const list = (await request(base, 'GET', '/backups', { cookie, csrf })).data.backups;
    assert.ok(list.length >= 1);
    assert.ok(list[0].name.startsWith('vutta-backup-'));
  });
});
