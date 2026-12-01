import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, Client, bootstrapAdmin } from './helpers.js';

async function setup() {
  const env = makeEnv();
  const admin = await bootstrapAdmin(env, { username: 'admin', password: 'Str0ngPass#2026' });
  return { env, admin };
}

// ---------------- RJ / Presenters ----------------

test('RJ lifecycle: create, list publicly, update, delete', async () => {
  const { env, admin } = await setup();
  const created = await admin.post('/api/rjs', {
    name: 'RJ Arjun', bio: 'Evening drive host', shows: 'Shandha Tarongo',
    social_links: { facebook: 'https://facebook.com/rjarjun' }
  });
  assert.equal(created.status, 201);
  const id = created.data.rj.id;

  const pub = new Client(env);
  const list = await pub.get('/api/rjs');
  assert.equal(list.status, 200);
  assert.equal(list.data.rjs.length, 1);
  assert.equal(list.data.rjs[0].social_links.facebook, 'https://facebook.com/rjarjun');
  assert.equal((await pub.get('/api/presenters')).status, 200);

  const upd = await admin.put(`/api/rjs/${id}`, { bio: 'Updated bio' });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.rj.bio, 'Updated bio');

  const anon = new Client(env);
  assert.equal((await anon.post('/api/rjs', { name: 'X' })).status, 401);
  assert.equal((await admin.del(`/api/rjs/${id}`)).status, 200);
  assert.equal((await pub.get('/api/rjs')).data.rjs.length, 0);
});

test('RJ validation: bad URL and missing name rejected', async () => {
  const { admin } = await setup();
  assert.equal((await admin.post('/api/rjs', { name: '' })).status, 400);
  assert.equal((await admin.post('/api/rjs', { name: 'RJ', photo: 'notaurl' })).status, 400);
  assert.equal((await admin.post('/api/rjs', { name: 'RJ', photo: 'ftp://x/y' })).status, 400);
});

// ---------------- Programmes ----------------

test('programme lifecycle with slug generation and aliases', async () => {
  const { env, admin } = await setup();
  const created = await admin.post('/api/programs', { title: 'Shokal Bhalobasha', language: 'Bengali' });
  assert.equal(created.status, 201);
  assert.equal(created.data.programme.slug, 'shokal-bhalobasha');

  const alias = await new Client(env).get('/api/programmes');
  assert.equal(alias.data.programmes.length, 1);

  const dup = await admin.post('/api/programmes', { title: 'Another', slug: 'shokal-bhalobasha' });
  assert.equal(dup.status, 409);

  const badLang = await admin.post('/api/programmes', { title: 'X', language: 'French' });
  assert.equal(badLang.status, 400);

  const id = created.data.programme.id;
  assert.equal((await admin.put(`/api/programs/${id}`, { description: 'Morning show' })).status, 200);
  assert.equal((await admin.del(`/api/programmes/${id}`)).status, 200);
});

// ---------------- Schedule ----------------

test('schedule create, conflict detection, deletion', async () => {
  const { env, admin } = await setup();
  const prog = await admin.post('/api/programs', { title: 'Daily Dose' });
  const pid = prog.data.programme.id;

  const slot = await admin.post('/api/schedule', {
    programme_id: pid, day_of_week: 1, start_time: '09:00', end_time: '11:00'
  });
  assert.equal(slot.status, 201);
  assert.equal((await new Client(env).get('/api/schedule')).data.schedule.length, 1);

  const overlap = await admin.post('/api/schedule', {
    programme_id: pid, day_of_week: 1, start_time: '10:00', end_time: '12:00'
  });
  assert.equal(overlap.status, 409);
  assert.equal(overlap.data.error, 'schedule_conflict');

  const invalidTime = await admin.post('/api/schedule', {
    programme_id: pid, day_of_week: 1, start_time: '9am', end_time: '10:00'
  });
  assert.equal(invalidTime.status, 400);

  const sameDay = await admin.post('/api/schedule', {
    programme_id: pid, day_of_week: 1, start_time: '12:00', end_time: '13:00'
  });
  assert.equal(sameDay.status, 201);
  assert.equal((await admin.del(`/api/schedule/${sameDay.data.slot.id}`)).status, 200);
  assert.equal((await admin.post('/api/schedule', {
    programme_id: pid, day_of_week: 1, start_time: '05:00', end_time: '05:00'
  })).status, 409);
});

// ---------------- Playlists ----------------

test('playlist CRUD, tracks, fallback switching, m3u export', async () => {
  const { env, admin } = await setup();
  const pl = await admin.post('/api/playlists', { name: 'VUTTA Rotation', mode: 'random', is_fallback: true });
  assert.equal(pl.status, 201);
  assert.equal(pl.data.playlist.is_fallback, 1);
  const plId = pl.data.playlist.id;

  const add1 = await admin.post(`/api/playlists/${plId}/tracks`, {
    title: 'Tomar Jonno', artist: 'Band Name', media_url: 'https://media.example.test/tomar-jonno.mp3', duration_seconds: 214
  });
  assert.equal(add1.status, 201);
  const add2 = await admin.post(`/api/playlists/${plId}/tracks`, {
    title: 'Shopno', media_url: 'https://media.example.test/shopno.mp3'
  });
  assert.equal(add2.status, 201);

  const badUrl = await admin.post(`/api/playlists/${plId}/tracks`, { title: 'Bad', media_url: 'nope' });
  assert.equal(badUrl.status, 400);

  const detail = await new Client(env).get(`/api/playlists/${plId}`);
  assert.equal(detail.data.tracks.length, 2);
  assert.deepEqual(detail.data.tracks.map((t) => t.position), [1, 2]);

  const pl2 = await admin.post('/api/playlists', { name: 'Night Wave', is_fallback: true });
  const after = await admin.get(`/api/playlists/${plId}`);
  assert.equal(after.data.playlist.is_fallback, 0);
  assert.equal((await admin.get(`/api/playlists/${pl2.data.playlist.id}`)).data.playlist.is_fallback, 1);

  const m3u = await new Client(env).get(`/api/playlists/${pl.data.playlist.slug}/m3u`);
  assert.equal(m3u.status, 200);
  assert.match(m3u.text, /#EXTM3U/);
  assert.match(m3u.text, /https:\/\/media\.example\.test\/tomar-jonno\.mp3/);
  assert.match(m3u.text, /Band Name - Tomar Jonno/);

  assert.equal((await admin.del(`/api/playlists/${plId}/tracks/${add1.data.track_id}`)).status, 200);
  assert.equal((await new Client(env).get(`/api/playlists/${plId}`)).data.tracks.length, 1);
  assert.equal((await admin.del(`/api/playlists/${plId}`)).status, 200);
  assert.equal((await new Client(env).get(`/api/playlists/${plId}`)).status, 404);
});

// ---------------- Podcasts ----------------

test('podcast CRUD with public visibility rules', async () => {
  const { env, admin } = await setup();
  const draft = await admin.post('/api/podcasts', {
    title: 'Episode 1: VUTTA Launch', audio_url: 'https://cdn.example.test/ep1.mp3',
    description: 'First episode', duration_seconds: 1800, episode_number: 1, language: 'Bengali'
  });
  assert.equal(draft.status, 201);
  assert.equal(draft.data.podcast.published, false);

  const pub = new Client(env);
  assert.equal((await pub.get('/api/podcasts')).data.podcasts.length, 0);
  assert.equal((await pub.get(`/api/podcasts/${draft.data.podcast.id}`)).status, 404);

  const pubBySlug = await pub.get('/api/podcasts/episode-1-vutta-launch');
  assert.equal(pubBySlug.status, 404);

  assert.equal((await admin.put(`/api/podcasts/${draft.data.podcast.id}`, { published: true })).status, 200);
  const visible = await pub.get('/api/podcasts');
  assert.equal(visible.data.podcasts.length, 1);
  assert.equal(visible.data.podcasts[0].slug, 'episode-1-vutta-launch');
  assert.equal((await pub.get('/api/podcasts/episode-1-vutta-launch')).status, 200);

  const badAudio = await admin.post('/api/podcasts', { title: 'E2', audio_url: 'javascript:alert(1)' });
  assert.equal(badAudio.status, 400);

  assert.equal((await admin.del(`/api/podcasts/${draft.data.podcast.id}`)).status, 200);
  assert.equal((await pub.get('/api/podcasts')).data.podcasts.length, 0);
});

test('podcast pagination respects limit and offset', async () => {
  const { env, admin } = await setup();
  for (let i = 1; i <= 5; i++) {
    await admin.post('/api/podcasts', {
      title: `Episode ${i}`, audio_url: `https://cdn.example.test/ep${i}.mp3`, published: true
    });
  }
  const page = await new Client(env).get('/api/podcasts?limit=2&offset=2');
  assert.equal(page.data.podcasts.length, 2);
  const all = await new Client(env).get('/api/podcasts');
  assert.equal(all.data.podcasts.length, 5);
});
