'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, int, bool, safeFilename, errorHandler } = require('../middleware/validate');

const router = express.Router();

function rowToPresenter(r) {
  let social = {};
  try { social = JSON.parse(r.social_links || '{}'); } catch (_) { /* ignore malformed */ }
  return {
    id: r.id, userId: r.user_id, name: r.name, bio: r.bio, photo: r.photo,
    shows: r.shows, socialLinks: social, isActive: !!r.is_active, createdAt: r.created_at
  };
}

router.get('/presenters', (req, res) => {
  const isAdmin = req.session && ['super_admin', 'administrator', 'radio_manager'].includes(req.session.role);
  const includeInactive = isAdmin && req.query.all === 'true';
  const rows = db.prepare(`SELECT * FROM presenters ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY name`).all();
  res.json({ presenters: rows.map(rowToPresenter) });
});

router.get('/presenters/:id', (req, res) => {
  const r = db.prepare('SELECT * FROM presenters WHERE id = ?').get(int(req.params.id, { name: 'id', min: 1 }));
  if (!r) return res.status(404).json({ error: 'Presenter not found' });
  res.json(rowToPresenter(r));
});

function validateSocial(v) {
  if (v === undefined || v === null) return '{}';
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('bad');
  const clean = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof k === 'string' && k.length <= 40 && typeof val === 'string' && val.length <= 300 && /^https?:\/\//.test(val)) {
      clean[k.replace(/[^a-z0-9_-]/gi, '')] = val;
    }
  }
  return JSON.stringify(clean);
}

router.post('/presenters', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const name = str(req.body.name, { name: 'name', max: 100 });
  const bio = str(req.body.bio || '', { name: 'bio', required: false, allowEmpty: true, max: 4000 });
  const shows = str(req.body.shows || '', { name: 'shows', required: false, allowEmpty: true, max: 500 });
  const photo = req.body.photo ? safeFilename(req.body.photo, { name: 'photo' }) : null;
  const userId = int(req.body.userId, { name: 'userId', required: false, min: 1, def: null });
  let social;
  try {
    social = validateSocial(req.body.socialLinks);
  } catch (_) {
    return res.status(400).json({ error: 'Validation failed', fields: { socialLinks: 'Must be an object of URL strings' } });
  }
  const info = db.prepare('INSERT INTO presenters (name, bio, shows, photo, user_id, social_links) VALUES (?, ?, ?, ?, ?, ?)')
    .run(name, bio, shows, photo, userId, social);
  audit({ userId: req.session.userId, username: req.session.username, action: 'presenter_created', detail: { id: Number(info.lastInsertRowid), name }, ip: req.ip });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/presenters/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = db.prepare('SELECT * FROM presenters WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'Presenter not found' });
  const updates = {};
  if (req.body.name !== undefined) updates.name = str(req.body.name, { name: 'name', max: 100 });
  if (req.body.bio !== undefined) updates.bio = str(req.body.bio, { name: 'bio', required: false, allowEmpty: true, max: 4000 });
  if (req.body.shows !== undefined) updates.shows = str(req.body.shows, { name: 'shows', required: false, allowEmpty: true, max: 500 });
  if (req.body.isActive !== undefined) updates.is_active = bool(req.body.isActive, { name: 'isActive' }) ? 1 : 0;
  if (req.body.socialLinks !== undefined) {
    try {
      updates.social_links = validateSocial(req.body.socialLinks);
    } catch (_) {
      return res.status(400).json({ error: 'Validation failed', fields: { socialLinks: 'Must be an object of URL strings' } });
    }
  }
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare(`UPDATE presenters SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => updates[k]), id);
    audit({ userId: req.session.userId, username: req.session.username, action: 'presenter_updated', detail: { id, keys }, ip: req.ip });
  }
  res.json({ ok: true });
});

router.delete('/presenters/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = db.prepare('SELECT id FROM presenters WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'Presenter not found' });
  db.prepare('DELETE FROM presenters WHERE id = ?').run(id);
  audit({ userId: req.session.userId, username: req.session.username, action: 'presenter_deleted', detail: { id }, ip: req.ip });
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
