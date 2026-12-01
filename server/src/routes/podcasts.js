'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, int, bool, ValidationError, errorHandler } = require('../middleware/validate');

const router = express.Router();

const LANGUAGES = ['bn', 'hi', 'en'];
const URL_RE = /^https?:\/\/\S+$/;

function slugify(text) {
  return String(text).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'episode';
}

function uniqueSlug(base, excludeId = null) {
  let candidate = base;
  for (let i = 2; ; i++) {
    const row = excludeId
      ? db.prepare('SELECT id FROM podcasts WHERE slug = ? AND id != ?').get(candidate, excludeId)
      : db.prepare('SELECT id FROM podcasts WHERE slug = ?').get(candidate);
    if (!row) return candidate;
    candidate = `${base}-${i}`;
  }
}

function rowToPodcast(r) {
  return {
    id: r.id, title: r.title, slug: r.slug, description: r.description,
    audioUrl: r.audio_url, durationSeconds: r.duration_seconds,
    episodeNumber: r.episode_number, language: r.language,
    published: !!r.published, createdAt: r.created_at
  };
}

function validatePodcastBody(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.title !== undefined) {
    out.title = str(body.title, { name: 'title', max: 160 });
  }
  if (!partial || body.audioUrl !== undefined) {
    const url = str(body.audioUrl, { name: 'audioUrl', max: 500 });
    if (!URL_RE.test(url)) {
      return res400({ audioUrl: 'Must be a valid http(s) URL' });
    }
    out.audio_url = url;
  }
  if (body.description !== undefined) {
    out.description = str(body.description, { name: 'description', required: false, allowEmpty: true, max: 4000 });
  }
  if (body.durationSeconds !== undefined) {
    out.duration_seconds = int(body.durationSeconds, { name: 'durationSeconds', required: false, min: 0, max: 86400, def: null });
  }
  if (body.episodeNumber !== undefined) {
    out.episode_number = int(body.episodeNumber, { name: 'episodeNumber', required: false, min: 1, max: 100000, def: null });
  }
  if (body.language !== undefined) {
    out.language = str(body.language, { name: 'language', max: 8 });
    if (!LANGUAGES.includes(out.language)) {
      return res400({ language: `Must be one of: ${LANGUAGES.join(', ')}` });
    }
  }
  if (body.published !== undefined) {
    out.published = bool(body.published, { name: 'published' }) ? 1 : 0;
  }
  return out;

  function res400(fields) {
    throw new ValidationError(fields);
  }
}

router.get('/podcasts', (req, res) => {
  const isAdmin = req.session && ['super_admin', 'administrator', 'radio_manager'].includes(req.session.role);
  const all = isAdmin && req.query.all === 'true';
  const limit = Math.min(Math.max(int(req.query.limit, { name: 'limit', required: false, min: 1, max: 100, def: 50 }), 1), 100);
  const offset = Math.max(int(req.query.offset, { name: 'offset', required: false, min: 0, max: 100000, def: 0 }), 0);
  const rows = db.prepare(`SELECT * FROM podcasts ${all ? '' : 'WHERE published = 1'} ORDER BY id DESC LIMIT ? OFFSET ?`).all(limit, offset);
  const total = db.prepare(`SELECT COUNT(*) AS n FROM podcasts ${all ? '' : 'WHERE published = 1'}`).get().n;
  res.json({ podcasts: rows.map(rowToPodcast), total, limit, offset });
});

router.get('/podcasts/:idOrSlug', (req, res) => {
  const key = String(req.params.idOrSlug);
  const r = /^\d+$/.test(key)
    ? db.prepare('SELECT * FROM podcasts WHERE id = ?').get(Number(key))
    : db.prepare('SELECT * FROM podcasts WHERE slug = ?').get(key);
  if (!r) return res.status(404).json({ error: 'Podcast not found' });
  const isAdmin = req.session && ['super_admin', 'administrator', 'radio_manager'].includes(req.session.role);
  if (!r.published && !isAdmin) return res.status(404).json({ error: 'Podcast not found' });
  res.json(rowToPodcast(r));
});

router.post('/podcasts', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const v = validatePodcastBody(req.body);
  const title = v.title;
  const slug = slugify(req.body.slug || title);
  const dup = db.prepare('SELECT id FROM podcasts WHERE slug = ?').get(slug);
  if (dup) return res.status(409).json({ error: 'A podcast with this slug already exists' });
  const info = db.prepare(`INSERT INTO podcasts (title, slug, description, audio_url, duration_seconds, episode_number, language, published, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(title, uniqueSlug(slug), v.description || '', v.audio_url, v.duration_seconds ?? null,
      v.episode_number ?? null, v.language || 'bn', v.published ?? 0, req.session.userId);
  audit({ userId: req.session.userId, username: req.session.username, action: 'podcast_created', detail: { id: Number(info.lastInsertRowid), title }, ip: req.ip });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/podcasts/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = db.prepare('SELECT * FROM podcasts WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'Podcast not found' });
  const updates = validatePodcastBody(req.body, { partial: true });
  if (req.body.slug !== undefined) {
    const s = slugify(str(req.body.slug, { name: 'slug', max: 80 }));
    const dup = db.prepare('SELECT id FROM podcasts WHERE slug = ? AND id != ?').get(s, id);
    if (dup) return res.status(409).json({ error: 'A podcast with this slug already exists' });
    updates.slug = uniqueSlug(s, id);
  }
  updates.updated_at = datetime('now');
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare(`UPDATE podcasts SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => updates[k]), id);
    audit({ userId: req.session.userId, username: req.session.username, action: 'podcast_updated', detail: { id, keys }, ip: req.ip });
  }
  res.json({ ok: true });
});

router.delete('/podcasts/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = db.prepare('SELECT id FROM podcasts WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'Podcast not found' });
  db.prepare('DELETE FROM podcasts WHERE id = ?').run(id);
  audit({ userId: req.session.userId, username: req.session.username, action: 'podcast_deleted', detail: { id }, ip: req.ip });
  res.json({ ok: true });
});

function datetime() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

router.use(errorHandler);
module.exports = router;
