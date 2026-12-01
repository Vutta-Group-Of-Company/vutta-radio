'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');
const { db, audit } = require('../db');
const config = require('../config');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, int, errorHandler } = require('../middleware/validate');
const { validateAudioUpload, saveAudioFile } = require('../services/audio');

const router = express.Router();

const MAX_BODY = 100 * 1024 * 1024;

function rawAudioBody(req, res, next) {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > config.maxUploadBytes) {
      req.removeAllListeners('data');
      res.status(413).json({ error: `File exceeds ${Math.floor(config.maxUploadBytes / 1024 / 1024)} MB limit` });
      req.destroy();
      return;
    }
    chunks.push(c);
  });
  req.on('end', () => {
    req.rawBody = Buffer.concat(chunks);
    next();
  });
  req.on('error', next);
}

router.get('/tracks', requireAuth, (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  let rows;
  if (q) {
    rows = db.prepare(`SELECT id, title, artist, album, filename, duration_seconds AS durationSeconds, mime_type AS mimeType, size_bytes AS sizeBytes, play_count AS playCount, created_at AS createdAt
                       FROM tracks WHERE title LIKE ? OR artist LIKE ? OR album LIKE ? ORDER BY created_at DESC LIMIT ? OFFSET ?`)
      .all(`%${q}%`, `%${q}%`, `%${q}%`, limit, offset);
  } else {
    rows = db.prepare(`SELECT id, title, artist, album, filename, duration_seconds AS durationSeconds, mime_type AS mimeType, size_bytes AS sizeBytes, play_count AS playCount, created_at AS createdAt
                       FROM tracks ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(limit, offset);
  }
  const total = db.prepare('SELECT COUNT(*) AS c FROM tracks').get().c;
  res.json({ tracks: rows, total });
});

router.post('/tracks', requireAuth, requireRole(...MANAGER_ROLES), rawAudioBody, (req, res) => {
  const title = str(req.headers['x-track-title'], { name: 'title', max: 200 });
  const artist = str(req.headers['x-track-artist'] || 'Unknown Artist', { name: 'artist', max: 200 });
  const album = str(req.headers['x-track-album'] || '', { name: 'album', required: false, allowEmpty: true, max: 200 });
  const filename = req.headers['x-track-filename'] || 'audio.mp3';
  if (!req.rawBody || !req.rawBody.length) {
    return res.status(400).json({ error: 'Validation failed', fields: { file: 'Audio file body is required' } });
  }
  const meta = validateAudioUpload(filename, req.rawBody);
  const filepath = saveAudioFile(meta.storedName, req.rawBody);
  const info = db.prepare(`INSERT INTO tracks (title, artist, album, filename, filepath, mime_type, size_bytes, uploaded_by)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(title, artist, album || null, meta.storedName, filepath, meta.mime, req.rawBody.length, req.session.userId);
  audit({ userId: req.session.userId, username: req.session.username, action: 'track_uploaded', detail: { trackId: Number(info.lastInsertRowid), title }, ip: req.ip });
  res.status(201).json({ id: Number(info.lastInsertRowid), storedAs: meta.storedName, mimeType: meta.mime });
});

router.patch('/tracks/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(id);
  if (!track) return res.status(404).json({ error: 'Track not found' });
  const updates = {};
  if (req.body.title !== undefined) updates.title = str(req.body.title, { name: 'title', max: 200 });
  if (req.body.artist !== undefined) updates.artist = str(req.body.artist, { name: 'artist', max: 200 });
  if (req.body.album !== undefined) updates.album = str(req.body.album, { name: 'album', required: false, allowEmpty: true, max: 200 });
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare(`UPDATE tracks SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => updates[k]), id);
    audit({ userId: req.session.userId, username: req.session.username, action: 'track_updated', detail: { trackId: id, keys }, ip: req.ip });
  }
  res.json({ ok: true });
});

router.delete('/tracks/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(id);
  if (!track) return res.status(404).json({ error: 'Track not found' });
  const used = db.prepare('SELECT COUNT(*) AS c FROM playlist_tracks WHERE track_id = ?').get(id).c;
  if (used > 0) {
    db.prepare('DELETE FROM playlist_tracks WHERE track_id = ?').run(id);
  }
  db.prepare('DELETE FROM tracks WHERE id = ?').run(id);
  try {
    if (track.filepath && track.filepath.startsWith(path.resolve(config.musicDir)) && fs.existsSync(track.filepath)) {
      fs.unlinkSync(track.filepath);
    }
  } catch (_) { /* keep DB consistent even if file removal fails */ }
  audit({ userId: req.session.userId, username: req.session.username, action: 'track_deleted', detail: { trackId: id }, ip: req.ip });
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
