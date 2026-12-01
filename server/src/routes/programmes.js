'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, int, bool, slug, errorHandler } = require('../middleware/validate');

const router = express.Router();

function rowToProgramme(r) {
  return {
    id: r.id, title: r.title, slug: r.slug, description: r.description,
    hostRjId: r.host_rj_id, hostName: r.host_name || null,
    language: r.language, artwork: r.artwork, isActive: !!r.is_active, createdAt: r.created_at
  };
}

function listQuery(includeInactive) {
  return `SELECT p.*, u.display_name AS host_name FROM programmes p
          LEFT JOIN users u ON u.id = p.host_rj_id ${includeInactive ? '' : 'WHERE p.is_active = 1'}
          ORDER BY p.title`;
}

router.get('/programmes', (req, res) => {
  const isAdmin = req.session && ['super_admin', 'administrator', 'radio_manager'].includes(req.session.role);
  const rows = db.prepare(listQuery(isAdmin && req.query.all === 'true')).all();
  res.json({ programmes: rows.map(rowToProgramme) });
});

router.get('/programmes/:id', (req, res) => {
  const p = db.prepare('SELECT p.*, u.display_name AS host_name FROM programmes p LEFT JOIN users u ON u.id = p.host_rj_id WHERE p.id = ?')
    .get(int(req.params.id, { name: 'id', min: 1 }));
  if (!p) return res.status(404).json({ error: 'Programme not found' });
  res.json(rowToProgramme(p));
});

router.post('/programmes', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const title = str(req.body.title, { name: 'title', max: 150 });
  const s = slug(req.body.slug || title, { name: 'slug' });
  const description = str(req.body.description || '', { name: 'description', required: false, allowEmpty: true, max: 3000 });
  const language = str(req.body.language || 'Bengali', { name: 'language', max: 50 });
  const hostRjId = int(req.body.hostRjId, { name: 'hostRjId', required: false, min: 1, def: null });
  if (db.prepare('SELECT id FROM programmes WHERE slug = ?').get(s)) {
    return res.status(409).json({ error: 'A programme with this slug already exists' });
  }
  const info = db.prepare('INSERT INTO programmes (title, slug, description, language, host_rj_id) VALUES (?, ?, ?, ?, ?)')
    .run(title, s, description, language, hostRjId);
  audit({ userId: req.session.userId, username: req.session.username, action: 'programme_created', detail: { id: Number(info.lastInsertRowid), title }, ip: req.ip });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/programmes/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = db.prepare('SELECT * FROM programmes WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'Programme not found' });
  const updates = {};
  if (req.body.title !== undefined) updates.title = str(req.body.title, { name: 'title', max: 150 });
  if (req.body.description !== undefined) updates.description = str(req.body.description, { name: 'description', required: false, allowEmpty: true, max: 3000 });
  if (req.body.language !== undefined) updates.language = str(req.body.language, { name: 'language', max: 50 });
  if (req.body.hostRjId !== undefined) updates.host_rj_id = int(req.body.hostRjId, { name: 'hostRjId', required: false, min: 1, def: null });
  if (req.body.isActive !== undefined) updates.is_active = bool(req.body.isActive, { name: 'isActive' }) ? 1 : 0;
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare(`UPDATE programmes SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`)
      .run(...keys.map((k) => updates[k]), id);
    audit({ userId: req.session.userId, username: req.session.username, action: 'programme_updated', detail: { id, keys }, ip: req.ip });
  }
  res.json({ ok: true });
});

router.delete('/programmes/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const p = db.prepare('SELECT id FROM programmes WHERE id = ?').get(id);
  if (!p) return res.status(404).json({ error: 'Programme not found' });
  db.prepare('DELETE FROM programmes WHERE id = ?').run(id);
  audit({ userId: req.session.userId, username: req.session.username, action: 'programme_deleted', detail: { id }, ip: req.ip });
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
