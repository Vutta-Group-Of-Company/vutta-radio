'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, int, num, bool, enumVal, slug, safeFilename, errorHandler } = require('../middleware/validate');
const { writePlaylistFile, deletePlaylistFile } = require('../services/playlists');

const router = express.Router();

function loadPlaylist(id) {
  return db.prepare('SELECT * FROM playlists WHERE id = ?').get(id);
}

function playlistWithTracks(p) {
  const tracks = db.prepare(`
    SELECT t.id, t.title, t.artist, t.duration_seconds AS durationSeconds, pt.position
    FROM playlist_tracks pt JOIN tracks t ON t.id = pt.track_id
    WHERE pt.playlist_id = ? ORDER BY pt.position`).all(p.id);
  return {
    id: p.id, name: p.name, slug: p.slug, mode: p.mode, crossfadeSeconds: p.crossfade_seconds,
    isFallback: !!p.is_fallback, isActive: !!p.is_active, liquidsoapFile: p.liquidsoap_file, tracks
  };
}

router.get('/playlists', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM playlists ORDER BY id').all();
  res.json({ playlists: rows.map(playlistWithTracks) });
});

router.get('/playlists/:id', requireAuth, (req, res) => {
  const p = loadPlaylist(int(req.params.id, { name: 'id', min: 1 }));
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  res.json(playlistWithTracks(p));
});

router.post('/playlists', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const name = str(req.body.name, { name: 'name', max: 100 });
  const s = slug(req.body.slug || name, { name: 'slug' });
  const mode = enumVal(req.body.mode, { name: 'mode', values: ['random', 'sequential'], def: 'random' });
  const crossfade = num(req.body.crossfadeSeconds, { name: 'crossfadeSeconds', min: 0, max: 15, def: 2 });
  const isFallback = bool(req.body.isFallback, { name: 'isFallback', def: false });
  if (db.prepare('SELECT id FROM playlists WHERE slug = ? OR name = ?').get(s, name)) {
    return res.status(409).json({ error: 'A playlist with this name or slug already exists' });
  }
  if (isFallback) {
    db.prepare('UPDATE playlists SET is_fallback = 0').run();
  }
  const info = db.prepare('INSERT INTO playlists (name, slug, mode, crossfade_seconds, is_fallback) VALUES (?, ?, ?, ?, ?)')
    .run(name, s, mode, crossfade, isFallback ? 1 : 0);
  const p = loadPlaylist(Number(info.lastInsertRowid));
  const file = writePlaylistFile(p);
  audit({ userId: req.session.userId, username: req.session.username, action: 'playlist_created', detail: { id: p.id, name, file }, ip: req.ip });
  res.status(201).json(playlistWithTracks(p));
});

router.patch('/playlists/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = loadPlaylist(id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  const updates = {};
  if (req.body.name !== undefined) updates.name = str(req.body.name, { name: 'name', max: 100 });
  if (req.body.mode !== undefined) updates.mode = enumVal(req.body.mode, { name: 'mode', values: ['random', 'sequential'] });
  if (req.body.crossfadeSeconds !== undefined) updates.crossfade_seconds = num(req.body.crossfadeSeconds, { name: 'crossfadeSeconds', min: 0, max: 15 });
  if (req.body.isActive !== undefined) updates.is_active = bool(req.body.isActive, { name: 'isActive' }) ? 1 : 0;
  if (req.body.isFallback !== undefined) {
    const isFallback = bool(req.body.isFallback, { name: 'isFallback' });
    if (isFallback) db.prepare('UPDATE playlists SET is_fallback = 0').run();
    updates.is_fallback = isFallback ? 1 : 0;
  }
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare(`UPDATE playlists SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .run(...keys.map((k) => updates[k]), id);
    writePlaylistFile(loadPlaylist(id));
    audit({ userId: req.session.userId, username: req.session.username, action: 'playlist_updated', detail: { id, keys }, ip: req.ip });
  }
  res.json(playlistWithTracks(loadPlaylist(id)));
});

router.delete('/playlists/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = loadPlaylist(id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  const fallback = db.prepare('SELECT id FROM playlists WHERE is_fallback = 1').get();
  if (fallback && fallback.id === id) {
    return res.status(400).json({ error: 'The fallback playlist cannot be deleted. Promote another playlist first.' });
  }
  db.prepare('DELETE FROM playlists WHERE id = ?').run(id);
  deletePlaylistFile(p);
  audit({ userId: req.session.userId, username: req.session.username, action: 'playlist_deleted', detail: { id }, ip: req.ip });
  res.json({ ok: true });
});

router.post('/playlists/:id/tracks', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = loadPlaylist(id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  const trackId = int(req.body.trackId, { name: 'trackId', min: 1 });
  const track = db.prepare('SELECT id FROM tracks WHERE id = ?').get(trackId);
  if (!track) return res.status(404).json({ error: 'Track not found' });
  const dup = db.prepare('SELECT 1 AS x FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').get(id, trackId);
  if (dup) return res.status(409).json({ error: 'Track already in playlist' });
  const pos = (db.prepare('SELECT COALESCE(MAX(position), 0) AS p FROM playlist_tracks WHERE playlist_id = ?').get(id).p) + 1;
  db.prepare('INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, ?)').run(id, trackId, pos);
  writePlaylistFile(p);
  res.status(201).json(playlistWithTracks(p));
});

router.delete('/playlists/:id/tracks/:trackId', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const trackId = int(req.params.trackId, { name: 'trackId', min: 1 });
  const p = loadPlaylist(id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').run(id, trackId);
  db.prepare(`UPDATE playlist_tracks SET position = (
                SELECT COUNT(*) + 1 FROM playlist_tracks pt2
                WHERE pt2.playlist_id = playlist_tracks.playlist_id AND pt2.position < playlist_tracks.position
              ) WHERE playlist_id = ?`).run(id);
  writePlaylistFile(p);
  res.json(playlistWithTracks(p));
});

router.post('/playlists/:id/reorder', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = loadPlaylist(id);
  if (!p) return res.status(404).json({ error: 'Playlist not found' });
  const order = Array.isArray(req.body.trackIds) ? req.body.trackIds : null;
  if (!order) return res.status(400).json({ error: 'Validation failed', fields: { trackIds: 'Must be an array of track ids' } });
  const existing = new Set(db.prepare('SELECT track_id AS id FROM playlist_tracks WHERE playlist_id = ?').all(id).map((r) => r.id));
  if (order.length !== existing.size || !order.every((t) => existing.has(Number(t)))) {
    return res.status(400).json({ error: 'trackIds must contain exactly the tracks currently in the playlist' });
  }
  db.prepare('BEGIN');
  try {
    order.forEach((trackId, idx) => {
      db.prepare('UPDATE playlist_tracks SET position = ? WHERE playlist_id = ? AND track_id = ?').run(idx + 1, id, Number(trackId));
    });
    db.prepare('COMMIT');
  } catch (e) {
    db.prepare('ROLLBACK');
    throw e;
  }
  writePlaylistFile(p);
  res.json(playlistWithTracks(p));
});

router.use(errorHandler);
module.exports = router;
