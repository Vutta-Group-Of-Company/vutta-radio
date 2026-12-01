'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, ADMIN_ROLES } = require('../middleware/session');
const { str, email, int, enumVal, errorHandler } = require('../middleware/validate');

const router = express.Router();

router.post('/contact', (req, res) => {
  const name = str(req.body.name, { name: 'name', max: 100 });
  const mail = email(req.body.email, { name: 'email' });
  const subject = str(req.body.subject, { name: 'subject', max: 200 });
  const message = str(req.body.message, { name: 'message', min: 10, max: 5000 });
  const info = db.prepare('INSERT INTO contact_messages (name, email, subject, message, ip) VALUES (?, ?, ?, ?, ?)')
    .run(name, mail, subject, message, req.ip);
  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

router.get('/contact-messages', requireAuth, requireRole(...ADMIN_ROLES), (req, res) => {
  const status = req.query.status ? enumVal(req.query.status, { name: 'status', values: ['new', 'read', 'archived'] }) : null;
  const rows = status
    ? db.prepare('SELECT id, name, email, subject, message, status, created_at AS createdAt FROM contact_messages WHERE status = ? ORDER BY id DESC LIMIT 200').all(status)
    : db.prepare('SELECT id, name, email, subject, message, status, created_at AS createdAt FROM contact_messages ORDER BY id DESC LIMIT 200').all();
  res.json({ messages: rows });
});

router.patch('/contact-messages/:id', requireAuth, requireRole(...ADMIN_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const status = enumVal(req.body.status, { name: 'status', values: ['new', 'read', 'archived'] });
  const msg = db.prepare('SELECT id FROM contact_messages WHERE id = ?').get(id);
  if (!msg) return res.status(404).json({ error: 'Message not found' });
  db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, id);
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
