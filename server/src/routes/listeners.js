'use strict';

const express = require('express');
const crypto = require('crypto');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, errorHandler } = require('../middleware/validate');
const { listenerLimiter } = require('../middleware/limiters');

const router = express.Router();

const MOUNT_RE = /^\/[a-z0-9._-]{1,60}$/i;

function hashKey(req) {
  return crypto.createHash('sha256').update(`${req.ip || 'unknown'}|${req.get('user-agent') || ''}`).digest('hex');
}

router.post('/listeners', listenerLimiter, (req, res) => {
  const mount = req.body && req.body.mount !== undefined
    ? str(req.body.mount, { name: 'mount', max: 60 })
    : '/autodj';
  if (!MOUNT_RE.test(mount)) {
    return res.status(400).json({ error: 'Validation failed', fields: { mount: 'Invalid mount point' } });
  }
  const event = req.body && req.body.event === 'disconnect' ? 'disconnect' : 'connect';
  const listenerKey = hashKey(req);
  db.prepare('INSERT INTO listener_events (mount, event, listener_key) VALUES (?, ?, ?)').run(mount, event, listenerKey);
  res.status(201).json({ ok: true });
});

router.get('/listeners', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const current = db.prepare(
    "SELECT COUNT(DISTINCT listener_key) AS n FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-5 minutes')"
      + " AND listener_key NOT IN (SELECT listener_key FROM listener_events WHERE event = 'disconnect' AND created_at >= datetime('now', '-5 minutes'))"
  ).get().n;
  const day = db.prepare("SELECT COUNT(*) AS n FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-1 day')").get().n;
  const week = db.prepare("SELECT COUNT(*) AS n FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-7 days')").get().n;
  const daily = db.prepare(
    "SELECT date(created_at) AS day, COUNT(*) AS connects FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-14 days') GROUP BY date(created_at) ORDER BY day"
  ).all();
  res.json({ currentListeners: current, connects24h: day, connects7d: week, daily });
});

router.use(errorHandler);
module.exports = router;
