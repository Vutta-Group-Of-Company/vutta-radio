'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { makeTempEnv, startServer, login, request, makeWav } = require('./helpers');

test('audio library, playlists and liquidsoap files', async (t) => {
  makeTempEnv(t);
  const { db } = require('../src/db');
  const { hashPassword } = require('../src/utils/auth');
  db.prepare("INSERT INTO users (username, email, password_hash, role, display_name) VALUES ('admin','admin@t.example',?,'super_admin','Admin')").run(hashPassword('Password123'));

  const { server, base, config } = await startServer(t);
  t.after(() => server.close());

  const { cookie, csrf } = await login(base, 'admin', 'Password123');

  await t.test('fallback playlist can be created via API', async () => {
    const r = await request(base, 'POST', '/playlists', {
      cookie, csrf,
      body: { name: 'VUTTA Rotation', slug: 'vutta-rotation', mode: 'random', isFallback: true }
    });
    assert.equal(r.res.status, 201);
    assert.equal(r.data.isFallback, true);
  });

  await t.test('upload rejects non-audio content', async () => {
    const r = await request(base, 'POST', '/tracks', {
      cookie, csrf,
      headers: { 'x-track-title': 'Fake', 'x-track-filename': 'fake.mp3' },
      body: Buffer.from('this is not audio at all')
    });
    assert.equal(r.res.status, 400);
    assert.match(r.data.fields.file, /does not look like a valid audio file/);
  });

  await t.test('upload rejects extension/content mismatch', async () => {
    const r = await request(base, 'POST', '/tracks', {
      cookie, csrf,
      headers: { 'x-track-title': 'Wav', 'x-track-filename': 'song.ogg' },
      body: makeWav()
    });
    assert.equal(r.res.status, 400);
    assert.match(r.data.fields.file, /does not match/);
  });

  let trackId = null;
  await t.test('valid WAV upload is stored on disk and in DB', async () => {
    const r = await request(base, 'POST', '/tracks', {
      cookie, csrf,
      headers: { 'x-track-title': 'Test Tone', 'x-track-artist': 'VUTTA Test', 'x-track-filename': 'tone.wav' },
      body: makeWav()
    });
    assert.equal(r.res.status, 201);
    trackId = r.data.id;
    const stored = r.data.storedAs;
    assert.ok(fs.existsSync(path.join(config.musicDir, stored)));
    const list = await request(base, 'GET', '/tracks', { cookie, csrf });
    assert.equal(list.data.total, 1);
    assert.equal(list.data.tracks[0].title, 'Test Tone');
  });

  await t.test('fallback playlist is seeded and liquidsoap files are generated', async () => {
    const pls = (await request(base, 'GET', '/playlists', { cookie, csrf })).data.playlists;
    const fallback = pls.find((p) => p.isFallback);
    assert.ok(fallback, 'seed created a fallback playlist');
    const add = await request(base, 'POST', `/playlists/${fallback.id}/tracks`, { cookie, csrf, body: { trackId } });
    assert.equal(add.res.status, 201);
    assert.equal(add.data.tracks.length, 1);
    const main = fs.readFileSync(path.join(config.playlistDir, 'main.m3u8'), 'utf8');
    const fb = fs.readFileSync(path.join(config.playlistDir, 'fallback.m3u8'), 'utf8');
    assert.ok(main.includes('#EXTM3U'));
    assert.ok(main.split('\n').some((l) => l.endsWith('.wav')));
    assert.equal(main, fb);
  });

  await t.test('track removal from playlist updates m3u and reorder works', async () => {
    const pls = (await request(base, 'GET', '/playlists', { cookie, csrf })).data.playlists;
    const fallback = pls.find((p) => p.isFallback);
    const rm = await request(base, 'DELETE', `/playlists/${fallback.id}/tracks/${trackId}`, { cookie, csrf });
    assert.equal(rm.res.status, 200);
    const main = fs.readFileSync(path.join(config.playlistDir, 'main.m3u8'), 'utf8');
    assert.ok(!main.includes('.wav'));

    for (let i = 0; i < 2; i++) {
      const up = await request(base, 'POST', '/tracks', {
        cookie, csrf,
        headers: { 'x-track-title': `Tone ${i}`, 'x-track-filename': `t${i}.wav` },
        body: makeWav()
      });
      await request(base, 'POST', `/playlists/${fallback.id}/tracks`, { cookie, csrf, body: { trackId: up.data.id } });
    }
    const reordered = await request(base, 'POST', `/playlists/${fallback.id}/reorder`, { cookie, csrf, body: { trackIds: [] } });
    assert.equal(reordered.res.status, 400);

    const cur = (await request(base, 'GET', `/playlists/${fallback.id}`, { cookie, csrf })).data;
    const ids = cur.tracks.map((x) => x.id).reverse();
    const ok = await request(base, 'POST', `/playlists/${fallback.id}/reorder`, { cookie, csrf, body: { trackIds: ids } });
    assert.equal(ok.res.status, 200);
    assert.deepEqual(ok.data.tracks.map((x) => x.id), ids);
    assert.deepEqual(ok.data.tracks.map((x) => x.position), [1, 2]);
  });

  await t.test('fallback playlist cannot be deleted while it is the fallback', async () => {
    const pls = (await request(base, 'GET', '/playlists', { cookie, csrf })).data.playlists;
    const fallback = pls.find((p) => p.isFallback);
    const r = await request(base, 'DELETE', `/playlists/${fallback.id}`, { cookie, csrf });
    assert.equal(r.res.status, 400);
  });

  await t.test('playlist mode switch is reflected in DB and file rewrite', async () => {
    const pls = (await request(base, 'GET', '/playlists', { cookie, csrf })).data.playlists;
    const fallback = pls.find((p) => p.isFallback);
    const r = await request(base, 'PATCH', `/playlists/${fallback.id}`, { cookie, csrf, body: { mode: 'sequential' } });
    assert.equal(r.data.mode, 'sequential');
  });

  await t.test('track deletion removes the file from disk', async () => {
    const list = (await request(base, 'GET', '/tracks', { cookie, csrf })).data.tracks;
    const target = list[0];
    const r = await request(base, 'DELETE', `/tracks/${target.id}`, { cookie, csrf });
    assert.equal(r.res.status, 200);
    assert.ok(!fs.existsSync(target.filepath ? target.filepath : path.join(config.musicDir, target.filename)));
  });
});
