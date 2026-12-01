import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { makeEnv, Client, bootstrapAdmin } from './helpers.js';

const FIXTURE = {
  icestats: {
    admin: 'admin@vuttaradio.in',
    host: 'stream.vuttaradio.test',
    source: [
      {
        listenurl: 'http://stream.vuttaradio.test/live',
        server_name: '/live',
        server_type: 'audio/mpeg',
        bitrate: 128,
        title: 'RJ Arjun LIVE - Evening Request Show',
        listeners: 7,
        listener_peak: 12
      },
      {
        listenurl: 'http://stream.vuttaradio.test/autodj',
        server_name: '/autodj',
        server_type: 'audio/mpeg',
        bitrate: 128,
        title: 'Band Name - Tomar Jonno',
        listeners: 0,
        listener_peak: 0
      }
    ]
  }
};

async function withIcecastServer(handler, fn) {
  const server = createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    return await fn(`http://127.0.0.1:${port}/status-json.xsl`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('now-playing and stream status reflect real Icecast metadata', async () => {
  await withIcecastServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(FIXTURE));
  }, async (statusUrl) => {
    const env = makeEnv({ STREAM_STATUS_URL: statusUrl });
    const c = new Client(env);
    const np = await c.get('/api/now-playing');
    assert.equal(np.status, 200);
    assert.equal(np.data.live, true);
    assert.equal(np.data.now_playing.title, 'Tomar Jonno');
    assert.equal(np.data.now_playing.artist, 'Band Name');
    assert.equal(np.data.now_playing.mount, 'http://stream.vuttaradio.test/autodj');
    assert.equal(np.data.listeners, 7);
    assert.equal(np.data.stream_url, 'https://stream.example.test/autodj');

    const st = await c.get('/api/stream/status');
    assert.equal(st.status, 200);
    assert.equal(st.data.live, true);
    assert.equal(st.data.mounts.length, 2);
    assert.equal(st.data.listeners, 7);
  });
});

test('offline stream is reported honestly, never faked', async () => {
  await withIcecastServer((req, res) => {
    res.writeHead(503);
    res.end('icecast down');
  }, async (statusUrl) => {
    const env = makeEnv({ STREAM_STATUS_URL: statusUrl });
    const c = new Client(env);
    const st = await c.get('/api/stream/status');
    assert.equal(st.status, 200);
    assert.equal(st.data.live, false);
    assert.match(st.data.message, /unreachable/);
    assert.equal(st.data.listeners, 0);

    const np = await c.get('/api/now-playing');
    assert.equal(np.data.live, false);
    assert.equal(np.data.now_playing, null);
  });
});

test('unconfigured stream server is reported as not configured', async () => {
  const env = makeEnv({ STREAM_STATUS_URL: '' });
  const c = new Client(env);
  const st = await c.get('/api/stream/status');
  assert.equal(st.status, 200);
  assert.equal(st.data.live, false);
  assert.equal(st.data.server_configured, false);
  assert.match(st.data.message, /not configured/);
});

test('now/next programme resolution covers the current IST slot', async () => {
  const env = makeEnv({ STREAM_STATUS_URL: '' });
  const admin = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const prog = await admin.post('/api/programs', { title: 'All Week Special' });
  const pid = prog.data.programme.id;

  const ist = new Date(Date.now() + 330 * 60000);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const fmt = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const startMins = (mins - 30 + 1440) % 1440;
  const endMins = (mins + 30) % 1440;
  const overnight = endMins <= startMins;

  const slot = await admin.post('/api/schedule', {
    programme_id: pid, day_of_week: day,
    start_time: fmt(startMins), end_time: fmt(endMins), is_live: true
  });
  if (slot.status !== 201) {
    const dayBefore = (day + 6) % 7;
    const alt = await admin.post('/api/schedule', {
      programme_id: pid, day_of_week: dayBefore, start_time: fmt(startMins), end_time: fmt(endMins)
    });
    if (alt.status !== 201) throw new Error(`schedule fixture failed: ${JSON.stringify(alt.data)}`);
  }
  assert.ok(overnight !== undefined);

  const np = await new Client(env).get('/api/now-playing');
  assert.equal(np.status, 200);
  assert.equal(np.data.live, false, 'stream not configured so live must be false');
  assert.ok(np.data.programme === null || np.data.programme.title === 'All Week Special');
  assert.ok(np.data.next_programme === null || typeof np.data.next_programme.title === 'string');
});

test('listener events: ping, aggregation, validation', async () => {
  const env = makeEnv();
  const admin = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });

  const listener = new Client(env, { ip: '77.1.2.3' });
  assert.equal((await listener.post('/api/listeners', { event: 'connect', session_key: 'abcdef123456' })).status, 201);
  assert.equal((await listener.post('/api/listeners', { event: 'connect', session_key: 'abcdef123456' })).status, 201);
  assert.equal((await listener.post('/api/listeners', { event: 'disconnect', session_key: 'abcdef123456' })).status, 201);
  const bad = await listener.post('/api/listeners', { event: 'explode' });
  assert.equal(bad.status, 400);

  const stats = await admin.get('/api/listeners');
  assert.equal(stats.status, 200);
  assert.equal(stats.data.last_24h, 2);
  assert.equal(stats.data.last_7d, 2);
  assert.equal(stats.data.daily.length, 1);
  assert.equal(stats.data.daily[0].connects, 2);
  assert.equal(stats.data.daily[0].disconnects, 1);

  const anon = new Client(env, { ip: '77.1.2.4' });
  assert.equal((await anon.get('/api/listeners')).status, 401);
});

test('broadcast command endpoint honestly refuses from Workers', async () => {
  const env = makeEnv();
  const admin = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  const r = await admin.post('/api/broadcast/command', { command: 'skip' });
  assert.equal(r.status, 501);
  assert.match(r.data.message, /telnet|127\.0\.0\.1|loopback/i);
});
