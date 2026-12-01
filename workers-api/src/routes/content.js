import { json, HttpError } from '../http.js';
import { str, int, num, bool, enumVal, slug, url, time } from '../validate.js';
import { audit } from '../audit.js';

const MANAGER = ['super_admin', 'administrator', 'radio_manager'];
const ADMIN = ['super_admin', 'administrator'];

function slugify(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim()
    .replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'item';
}

async function uniqueSlug(env, table, base, explicit = false) {
  const row = await env.DB.prepare(`SELECT id FROM ${table} WHERE slug = ?`).bind(base).first();
  if (!row) return base;
  if (explicit) throw new HttpError(409, 'conflict', `Slug "${base}" is already in use`);
  let candidate = `${base}-2`;
  for (let i = 3; i < 100; i++) {
    const taken = await env.DB.prepare(`SELECT id FROM ${table} WHERE slug = ?`).bind(candidate).first();
    if (!taken) return candidate;
    candidate = `${base}-${i}`;
  }
  throw new HttpError(409, 'conflict', 'Could not generate a unique slug');
}

function parseSocial(s) {
  try { return JSON.parse(s); } catch { return {}; }
}

export function register(router) {
  // ---------- RJ / Presenters ----------
  const listRjs = async (ctx) => {
    const activeOnly = ctx.query.all !== '1';
    const rows = await ctx.env.DB.prepare(
      `SELECT * FROM presenters ${activeOnly ? 'WHERE is_active = 1' : ''} ORDER BY name`
    ).all();
    return json({ rjs: (rows.results || []).map((r) => ({ ...r, social_links: parseSocial(r.social_links) })) });
  };
  router.get('/api/rjs', listRjs, { public: true });
  router.get('/api/presenters', listRjs, { public: true });

  const createRj = async (ctx) => {
    const name = str(ctx.body, 'name', { max: 120 });
    const bio = str(ctx.body, 'bio', { max: 4000, optional: true, fallback: '' });
    const photo = url(ctx.body, 'photo', { optional: true });
    const shows = str(ctx.body, 'shows', { max: 500, optional: true, fallback: '' });
    let social = ctx.body.social_links ?? {};
    if (typeof social === 'string') { try { social = JSON.parse(social); } catch { throw new HttpError(400, 'validation_error', 'social_links must be valid JSON'); } }
    if (typeof social !== 'object' || social === null || Array.isArray(social)) throw new HttpError(400, 'validation_error', 'social_links must be an object');
    const r = await ctx.env.DB.prepare(
      'INSERT INTO presenters (name, bio, photo, shows, social_links) VALUES (?, ?, ?, ?, ?)'
    ).bind(name, bio, photo, shows, JSON.stringify(social)).run();
    await audit(ctx.env, ctx.auth.user, 'rj_create', name, ctx.ip);
    return json({ rj: { id: Number(r.meta.last_row_id), name, bio, photo, shows, social_links: social, is_active: true } }, 201);
  };
  router.post('/api/rjs', createRj, { roles: MANAGER });
  router.post('/api/presenters', createRj, { roles: MANAGER });

  const updateRj = async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM presenters WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'RJ not found');
    const updates = {};
    for (const key of ['name', 'bio', 'shows']) {
      if (ctx.body[key] !== undefined) updates[key] = str(ctx.body, key, { max: key === 'bio' ? 4000 : 500 });
    }
    if (ctx.body.photo !== undefined) updates.photo = url(ctx.body, 'photo', { optional: true });
    if (ctx.body.is_active !== undefined) updates.is_active = bool(ctx.body, 'is_active');
    if (ctx.body.social_links !== undefined) {
      let social = ctx.body.social_links;
      if (typeof social === 'string') { try { social = JSON.parse(social); } catch { throw new HttpError(400, 'validation_error', 'social_links must be valid JSON'); } }
      updates.social_links = JSON.stringify(social);
    }
    const keys = Object.keys(updates);
    if (!keys.length) throw new HttpError(400, 'validation_error', 'No updatable fields provided');
    await ctx.env.DB.prepare(`UPDATE presenters SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`)
      .bind(...keys.map((k) => updates[k]), id).run();
    await audit(ctx.env, ctx.auth.user, 'rj_update', `id=${id}`, ctx.ip);
    const updated = await ctx.env.DB.prepare('SELECT * FROM presenters WHERE id = ?').bind(id).first();
    return json({ rj: { ...updated, social_links: parseSocial(updated.social_links) } });
  };
  router.put('/api/rjs/:id', updateRj, { roles: MANAGER });
  router.put('/api/presenters/:id', updateRj, { roles: MANAGER });

  const deleteRj = async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM presenters WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'RJ not found');
    await ctx.env.DB.prepare('DELETE FROM presenters WHERE id = ?').bind(id).run();
    await audit(ctx.env, ctx.auth.user, 'rj_delete', `id=${id}`, ctx.ip);
    return json({ ok: true });
  };
  router.delete('/api/rjs/:id', deleteRj, { roles: ADMIN });
  router.delete('/api/presenters/:id', deleteRj, { roles: ADMIN });

  // ---------- Programmes ----------
  const listProgrammes = async (ctx) => {
    const activeOnly = ctx.query.all !== '1';
    const rows = await ctx.env.DB.prepare(
      `SELECT p.*, pr.name AS host_name FROM programmes p
       LEFT JOIN presenters pr ON pr.user_id = p.host_rj_id
       ${activeOnly ? 'WHERE p.is_active = 1' : ''} ORDER BY p.title`
    ).all();
    return json({ programmes: rows.results || [] });
  };
  router.get('/api/programs', listProgrammes, { public: true });
  router.get('/api/programmes', listProgrammes, { public: true });

  const createProgramme = async (ctx) => {
    const title = str(ctx.body, 'title', { max: 150 });
    const s = slug(ctx.body, 'slug', { optional: true, fallback: slugify(title) });
    const finalSlug = await uniqueSlug(ctx.env, 'programmes', s, ctx.body.slug !== undefined);
    const description = str(ctx.body, 'description', { max: 4000, optional: true, fallback: '' });
    const language = enumVal(ctx.body, 'language', ['Bengali', 'Hindi', 'English'], { optional: true, fallback: 'Bengali' });
    const artwork = url(ctx.body, 'artwork', { optional: true });
    const hostRjId = int(ctx.body, 'host_rj_id', { optional: true });
    const r = await ctx.env.DB.prepare(
      'INSERT INTO programmes (title, slug, description, language, artwork, host_rj_id) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(title, finalSlug, description, language, artwork, hostRjId).run();
    await audit(ctx.env, ctx.auth.user, 'programme_create', title, ctx.ip);
    return json({ programme: { id: Number(r.meta.last_row_id), title, slug: finalSlug, description, language, artwork, host_rj_id: hostRjId, is_active: true } }, 201);
  };
  router.post('/api/programs', createProgramme, { roles: MANAGER });
  router.post('/api/programmes', createProgramme, { roles: MANAGER });

  const updateProgramme = async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM programmes WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'Programme not found');
    const updates = {};
    if (ctx.body.title !== undefined) updates.title = str(ctx.body, 'title', { max: 150 });
    if (ctx.body.description !== undefined) updates.description = str(ctx.body, 'description', { max: 4000 });
    if (ctx.body.language !== undefined) updates.language = enumVal(ctx.body, 'language', ['Bengali', 'Hindi', 'English']);
    if (ctx.body.artwork !== undefined) updates.artwork = url(ctx.body, 'artwork', { optional: true });
    if (ctx.body.host_rj_id !== undefined) updates.host_rj_id = int(ctx.body, 'host_rj_id', { optional: true });
    if (ctx.body.is_active !== undefined) updates.is_active = bool(ctx.body, 'is_active');
    const keys = Object.keys(updates);
    if (!keys.length) throw new HttpError(400, 'validation_error', 'No updatable fields provided');
    await ctx.env.DB.prepare(`UPDATE programmes SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .bind(...keys.map((k) => updates[k]), id).run();
    await audit(ctx.env, ctx.auth.user, 'programme_update', `id=${id}`, ctx.ip);
    return json({ programme: await ctx.env.DB.prepare('SELECT * FROM programmes WHERE id = ?').bind(id).first() });
  };
  router.put('/api/programs/:id', updateProgramme, { roles: MANAGER });
  router.put('/api/programmes/:id', updateProgramme, { roles: MANAGER });

  const deleteProgramme = async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM programmes WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'Programme not found');
    await ctx.env.DB.prepare('DELETE FROM programmes WHERE id = ?').bind(id).run();
    await audit(ctx.env, ctx.auth.user, 'programme_delete', `id=${id}`, ctx.ip);
    return json({ ok: true });
  };
  router.delete('/api/programs/:id', deleteProgramme, { roles: ADMIN });
  router.delete('/api/programmes/:id', deleteProgramme, { roles: ADMIN });

  // ---------- Schedule ----------
  router.get('/api/schedule', async (ctx) => {
    const rows = await ctx.env.DB.prepare(
      `SELECT ss.*, p.title AS programme_title, p.slug AS programme_slug, p.language,
              pr.name AS rj_name, pl.name AS playlist_name
       FROM schedule_slots ss
       JOIN programmes p ON p.id = ss.programme_id
       LEFT JOIN presenters pr ON pr.user_id = ss.live_rj_id
       LEFT JOIN playlists pl ON pl.id = ss.playlist_id
       ORDER BY ss.day_of_week, ss.start_time`
    ).all();
    return json({ schedule: rows.results || [] });
  }, { public: true });

  router.post('/api/schedule', async (ctx) => {
    const programmeId = int(ctx.body, 'programme_id');
    const programme = await ctx.env.DB.prepare('SELECT * FROM programmes WHERE id = ?').bind(programmeId).first();
    if (!programme) throw new HttpError(404, 'not_found', 'Programme not found');
    const day = int(ctx.body, 'day_of_week', { min: 0, max: 6 });
    const start = time(ctx.body, 'start_time');
    const end = time(ctx.body, 'end_time');
    const playlistId = int(ctx.body, 'playlist_id', { optional: true });
    const isLive = bool(ctx.body, 'is_live', { optional: true, fallback: 0 });
    const liveRjId = isLive ? int(ctx.body, 'live_rj_id', { optional: true }) : null;

    if (start === end) throw new HttpError(409, 'schedule_conflict', 'start_time and end_time must differ');

    const overlapping = await ctx.env.DB.prepare(
      `SELECT ss.id, p.title FROM schedule_slots ss JOIN programmes p ON p.id = ss.programme_id
       WHERE ss.day_of_week = ? AND (
         (ss.start_time < ss.end_time AND ? < ss.end_time AND ? > ss.start_time)
         OR (ss.start_time > ss.end_time AND (? >= ss.start_time OR ? < ss.end_time))
       ) LIMIT 1`
    ).bind(day, start, end, start, start).first();
    if (overlapping) {
      throw new HttpError(409, 'schedule_conflict', `Overlaps with "${overlapping.title}" (slot #${overlapping.id})`);
    }

    const r = await ctx.env.DB.prepare(
      'INSERT INTO schedule_slots (programme_id, playlist_id, day_of_week, start_time, end_time, live_rj_id, is_live) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).bind(programmeId, playlistId, day, start, end, liveRjId, isLive).run();
    await audit(ctx.env, ctx.auth.user, 'schedule_create', `programme=${programmeId} day=${day} ${start}-${end}`, ctx.ip);
    return json({ slot: { id: Number(r.meta.last_row_id), programme_id: programmeId, playlist_id: playlistId, day_of_week: day, start_time: start, end_time: end, live_rj_id: liveRjId, is_live: !!isLive } }, 201);
  }, { roles: MANAGER });

  router.delete('/api/schedule/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM schedule_slots WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'Schedule slot not found');
    await ctx.env.DB.prepare('DELETE FROM schedule_slots WHERE id = ?').bind(id).run();
    await audit(ctx.env, ctx.auth.user, 'schedule_delete', `id=${id}`, ctx.ip);
    return json({ ok: true });
  }, { roles: MANAGER });

  // ---------- Playlists ----------
  router.get('/api/playlists', async (ctx) => {
    const rows = await ctx.env.DB.prepare('SELECT * FROM playlists ORDER BY name').all();
    return json({ playlists: rows.results || [] });
  }, { public: true });

  router.get('/api/playlists/:id', async (ctx) => {
    const playlist = await resolvePlaylist(ctx.env, ctx.params.id);
    const tracks = await ctx.env.DB.prepare(
      `SELECT t.id, t.title, t.artist, t.album, t.media_url, t.duration_seconds, pt.position
       FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
       WHERE pt.playlist_id = ? ORDER BY pt.position`
    ).bind(playlist.id).all();
    return json({ playlist, tracks: tracks.results || [] });
  }, { public: true });

  router.post('/api/playlists', async (ctx) => {
    const name = str(ctx.body, 'name', { max: 100 });
    const s = slug(ctx.body, 'slug', { optional: true, fallback: slugify(name) });
    const finalSlug = await uniqueSlug(ctx.env, 'playlists', s, ctx.body.slug !== undefined);
    const mode = enumVal(ctx.body, 'mode', ['random', 'sequential'], { optional: true, fallback: 'random' });
    const crossfade = num(ctx.body, 'crossfade_seconds', { min: 0, max: 30, optional: true, fallback: 2 });
    const isFallback = bool(ctx.body, 'is_fallback', { optional: true, fallback: 0 });
    if (isFallback) await ctx.env.DB.prepare('UPDATE playlists SET is_fallback = 0').run();
    const r = await ctx.env.DB.prepare(
      'INSERT INTO playlists (name, slug, mode, crossfade_seconds, is_fallback) VALUES (?, ?, ?, ?, ?)'
    ).bind(name, finalSlug, mode, crossfade, isFallback).run();
    await audit(ctx.env, ctx.auth.user, 'playlist_create', name, ctx.ip);
    return json({ playlist: { id: Number(r.meta.last_row_id), name, slug: finalSlug, mode, crossfade_seconds: crossfade, is_fallback: isFallback, is_active: 1 } }, 201);
  }, { roles: MANAGER });

  router.put('/api/playlists/:id', async (ctx) => {
    const playlist = await resolvePlaylist(ctx.env, ctx.params.id);
    const updates = {};
    if (ctx.body.name !== undefined) updates.name = str(ctx.body, 'name', { max: 100 });
    if (ctx.body.mode !== undefined) updates.mode = enumVal(ctx.body, 'mode', ['random', 'sequential']);
    if (ctx.body.crossfade_seconds !== undefined) updates.crossfade_seconds = num(ctx.body, 'crossfade_seconds', { min: 0, max: 30 });
    if (ctx.body.is_active !== undefined) updates.is_active = bool(ctx.body, 'is_active');
    if (ctx.body.is_fallback !== undefined) {
      updates.is_fallback = bool(ctx.body, 'is_fallback');
      if (updates.is_fallback) await ctx.env.DB.prepare('UPDATE playlists SET is_fallback = 0').run();
    }
    const keys = Object.keys(updates);
    if (!keys.length) throw new HttpError(400, 'validation_error', 'No updatable fields provided');
    await ctx.env.DB.prepare(`UPDATE playlists SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .bind(...keys.map((k) => updates[k]), playlist.id).run();
    await audit(ctx.env, ctx.auth.user, 'playlist_update', `id=${playlist.id}`, ctx.ip);
    return json({ playlist: await ctx.env.DB.prepare('SELECT * FROM playlists WHERE id = ?').bind(playlist.id).first() });
  }, { roles: MANAGER });

  router.delete('/api/playlists/:id', async (ctx) => {
    const playlist = await resolvePlaylist(ctx.env, ctx.params.id);
    await ctx.env.DB.prepare('DELETE FROM playlists WHERE id = ?').bind(playlist.id).run();
    await audit(ctx.env, ctx.auth.user, 'playlist_delete', `id=${playlist.id}`, ctx.ip);
    return json({ ok: true });
  }, { roles: ADMIN });

  router.post('/api/playlists/:id/tracks', async (ctx) => {
    const playlist = await resolvePlaylist(ctx.env, ctx.params.id);
    let trackId = int(ctx.body, 'track_id', { optional: true });
    if (!trackId) {
      const title = str(ctx.body, 'title', { max: 200 });
      const artist = str(ctx.body, 'artist', { max: 200, optional: true, fallback: 'Unknown Artist' });
      const mediaUrl = url(ctx.body, 'media_url');
      const duration = num(ctx.body, 'duration_seconds', { min: 0, max: 1e6, optional: true });
      const r = await ctx.env.DB.prepare(
        'INSERT INTO tracks (title, artist, media_url, duration_seconds, created_by) VALUES (?, ?, ?, ?, ?)'
      ).bind(title, artist, mediaUrl, duration, ctx.auth.user.id).run();
      trackId = Number(r.meta.last_row_id);
    } else {
      const t = await ctx.env.DB.prepare('SELECT id FROM tracks WHERE id = ?').bind(trackId).first();
      if (!t) throw new HttpError(404, 'not_found', 'Track not found');
    }
    const posRow = await ctx.env.DB.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM playlist_tracks WHERE playlist_id = ?')
      .bind(playlist.id).first();
    await ctx.env.DB.prepare('INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, ?)')
      .bind(playlist.id, trackId, Number(posRow.p) + 1).run();
    await audit(ctx.env, ctx.auth.user, 'playlist_track_add', `playlist=${playlist.id} track=${trackId}`, ctx.ip);
    return json({ ok: true, track_id: trackId }, 201);
  }, { roles: MANAGER });

  router.delete('/api/playlists/:id/tracks/:trackId', async (ctx) => {
    const playlist = await resolvePlaylist(ctx.env, ctx.params.id);
    await ctx.env.DB.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?')
      .bind(playlist.id, Number(ctx.params.trackId)).run();
    await audit(ctx.env, ctx.auth.user, 'playlist_track_remove', `playlist=${playlist.id} track=${ctx.params.trackId}`, ctx.ip);
    return json({ ok: true });
  }, { roles: MANAGER });

  // M3U export consumed directly by Liquidsoap (playlist reload_mode=watch).
  router.get('/api/playlists/:id/m3u', async (ctx) => {
    const playlist = await resolvePlaylist(ctx.env, ctx.params.id);
    const rows = await ctx.env.DB.prepare(
      `SELECT t.title, t.artist, t.media_url, t.duration_seconds
       FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
       WHERE pt.playlist_id = ? AND ? = 1 ORDER BY pt.position`
    ).bind(playlist.id, playlist.is_active ? 1 : 0).all();
    let out = '#EXTM3U\n';
    for (const t of rows.results || []) {
      out += `#EXTINF:${Math.round(t.duration_seconds || -1)},${t.artist ?? ''} - ${t.title}\n${t.media_url}\n`;
    }
    return new Response(out, { status: 200, headers: { 'Content-Type': 'audio/x-mpegurl; charset=utf-8' } });
  }, { public: true });

  // ---------- Podcasts ----------
  router.get('/api/podcasts', async (ctx) => {
    const limit = Math.min(Number(ctx.query.limit || 50), 100);
    const offset = Math.max(Number(ctx.query.offset || 0), 0);
    const all = ctx.query.all === '1';
    const rows = await ctx.env.DB.prepare(
      `SELECT id, title, slug, description, audio_url, duration_seconds, episode_number, language, published, created_at
       FROM podcasts ${all ? '' : 'WHERE published = 1'} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
    ).bind(limit, offset).all();
    return json({ podcasts: rows.results || [], limit, offset });
  }, { public: true });

  router.get('/api/podcasts/:idOrSlug', async (ctx) => {
    const key = ctx.params.idOrSlug;
    const row = /^\d+$/.test(key)
      ? await ctx.env.DB.prepare('SELECT * FROM podcasts WHERE id = ?').bind(Number(key)).first()
      : await ctx.env.DB.prepare('SELECT * FROM podcasts WHERE slug = ?').bind(key).first();
    if (!row || (!row.published && !ctx.auth)) throw new HttpError(404, 'not_found', 'Podcast not found');
    return json({ podcast: row });
  }, { public: true });

  router.post('/api/podcasts', async (ctx) => {
    const title = str(ctx.body, 'title', { max: 200 });
    const s = slug(ctx.body, 'slug', { optional: true, fallback: slugify(title) });
    const finalSlug = await uniqueSlug(ctx.env, 'podcasts', s, ctx.body.slug !== undefined);
    const description = str(ctx.body, 'description', { max: 4000, optional: true, fallback: '' });
    const audioUrl = url(ctx.body, 'audio_url');
    const duration = num(ctx.body, 'duration_seconds', { min: 0, max: 1e6, optional: true });
    const episode = int(ctx.body, 'episode_number', { min: 0, max: 1000000, optional: true });
    const language = enumVal(ctx.body, 'language', ['Bengali', 'Hindi', 'English'], { optional: true, fallback: 'Bengali' });
    const published = bool(ctx.body, 'published', { optional: true, fallback: 0 });
    const r = await ctx.env.DB.prepare(
      'INSERT INTO podcasts (title, slug, description, audio_url, duration_seconds, episode_number, language, published, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind(title, finalSlug, description, audioUrl, duration, episode, language, published, ctx.auth.user.id).run();
    await audit(ctx.env, ctx.auth.user, 'podcast_create', title, ctx.ip);
    return json({ podcast: { id: Number(r.meta.last_row_id), title, slug: finalSlug, audio_url: audioUrl, published: !!published } }, 201);
  }, { roles: MANAGER });

  router.put('/api/podcasts/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM podcasts WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'Podcast not found');
    const updates = {};
    if (ctx.body.title !== undefined) updates.title = str(ctx.body, 'title', { max: 200 });
    if (ctx.body.description !== undefined) updates.description = str(ctx.body, 'description', { max: 4000 });
    if (ctx.body.audio_url !== undefined) updates.audio_url = url(ctx.body, 'audio_url');
    if (ctx.body.duration_seconds !== undefined) updates.duration_seconds = num(ctx.body, 'duration_seconds', { min: 0, max: 1e6 });
    if (ctx.body.episode_number !== undefined) updates.episode_number = int(ctx.body, 'episode_number', { min: 0, max: 1000000 });
    if (ctx.body.language !== undefined) updates.language = enumVal(ctx.body, 'language', ['Bengali', 'Hindi', 'English']);
    if (ctx.body.published !== undefined) updates.published = bool(ctx.body, 'published');
    const keys = Object.keys(updates);
    if (!keys.length) throw new HttpError(400, 'validation_error', 'No updatable fields provided');
    await ctx.env.DB.prepare(`UPDATE podcasts SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .bind(...keys.map((k) => updates[k]), id).run();
    await audit(ctx.env, ctx.auth.user, 'podcast_update', `id=${id}`, ctx.ip);
    return json({ podcast: await ctx.env.DB.prepare('SELECT * FROM podcasts WHERE id = ?').bind(id).first() });
  }, { roles: MANAGER });

  router.delete('/api/podcasts/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const row = await ctx.env.DB.prepare('SELECT * FROM podcasts WHERE id = ?').bind(id).first();
    if (!row) throw new HttpError(404, 'not_found', 'Podcast not found');
    await ctx.env.DB.prepare('DELETE FROM podcasts WHERE id = ?').bind(id).run();
    await audit(ctx.env, ctx.auth.user, 'podcast_delete', `id=${id}`, ctx.ip);
    return json({ ok: true });
  }, { roles: ADMIN });
}

async function resolvePlaylist(env, idOrSlug) {
  const key = String(idOrSlug);
  const row = /^\d+$/.test(key)
    ? await env.DB.prepare('SELECT * FROM playlists WHERE id = ?').bind(Number(key)).first()
    : await env.DB.prepare('SELECT * FROM playlists WHERE slug = ?').bind(key).first();
  if (!row) throw new HttpError(404, 'not_found', 'Playlist not found');
  return row;
}
