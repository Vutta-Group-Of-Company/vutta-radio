'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, ADMIN_ROLES } = require('../middleware/session');
const { hashPassword, ROLES, ROLE_LABELS } = require('../utils/auth');
const { str, email, enumVal, int, bool, errorHandler } = require('../middleware/validate');

const router = express.Router();

router.get('/', requireAuth, requireRole(...ADMIN_ROLES), (req, res) => {
  const rows = db.prepare('SELECT id, username, email, role, display_name AS displayName, is_active AS isActive, created_at AS createdAt FROM users ORDER BY id').all();
  res.json({ users: rows.map((r) => ({ ...r, isActive: !!r.isActive, roleLabel: ROLE_LABELS[r.role] })) });
});

router.post('/', requireAuth, requireRole('super_admin'), (req, res) => {
  const username = str(req.body.username, { name: 'username', min: 3, max: 60, pattern: /^[A-Za-z0-9._-]+$/ });
  const mail = email(req.body.email, { name: 'email' });
  const password = str(req.body.password, { name: 'password', min: 10, max: 200 });
  const role = enumVal(req.body.role, { name: 'role', values: ROLES });
  const displayName = str(req.body.displayName, { name: 'displayName', max: 100 });
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return res.status(400).json({ error: 'Validation failed', fields: { password: 'Must contain letters and numbers' } });
  }
  const dup = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, mail);
  if (dup) return res.status(409).json({ error: 'Username or email already exists' });
  const info = db.prepare('INSERT INTO users (username, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)')
    .run(username, mail, hashPassword(password), role, displayName);
  audit({ userId: req.session.userId, username: req.session.username, action: 'user_created', detail: { newUserId: info.lastInsertRowid, role }, ip: req.ip });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/:id', requireAuth, requireRole('super_admin'), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const updates = {};
  if (req.body.displayName !== undefined) updates.display_name = str(req.body.displayName, { name: 'displayName', max: 100 });
  if (req.body.role !== undefined) updates.role = enumVal(req.body.role, { name: 'role', values: ROLES });
  if (req.body.isActive !== undefined) updates.is_active = bool(req.body.isActive, { name: 'isActive' }) ? 1 : 0;
  if (req.body.email !== undefined) {
    const mail = email(req.body.email, { name: 'email' });
    const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(mail, id);
    if (dup) return res.status(409).json({ error: 'Email already in use' });
    updates.email = mail;
  }
  if (id === req.session.userId && updates.is_active === 0) {
    return res.status(400).json({ error: 'You cannot deactivate your own account' });
  }
  const keys = Object.keys(updates);
  if (keys.length) {
    const setSql = keys.map((k) => `${k} = ?`).join(', ');
    db.prepare(`UPDATE users SET ${setSql}, updated_at = datetime('now') WHERE id = ?`).run(...keys.map((k) => updates[k]), id);
    audit({ userId: req.session.userId, username: req.session.username, action: 'user_updated', detail: { targetId: id, keys }, ip: req.ip });
  }
  res.json({ ok: true });
});

router.post('/:id/reset-password', requireAuth, requireRole('super_admin'), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const password = str(req.body.newPassword, { name: 'newPassword', min: 10, max: 200 });
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return res.status(400).json({ error: 'Validation failed', fields: { newPassword: 'Must contain letters and numbers' } });
  }
  const user = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hashPassword(password), id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  audit({ userId: req.session.userId, username: req.session.username, action: 'user_password_reset', detail: { targetId: id }, ip: req.ip });
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
