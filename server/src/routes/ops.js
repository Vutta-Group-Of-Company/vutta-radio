'use strict';

const express = require('express');
const { db, audit } = require('../db');
const config = require('../config');
const { requireAuth, requireRole, ADMIN_ROLES } = require('../middleware/session');
const { str, int, enumVal, errorHandler } = require('../middleware/validate');
const { fetchIcecastStatus, recordListenerSnapshot } = require('../services/icecast');
const { createBackup, listBackups } = require('../services/backup');

const router = express.Router();

router.get('/stats/listeners', requireAuth, requireRole(...ADMIN_ROLES, 'radio_manager'), async (req, res) => {
  try {
    const status = await fetchIcecastStatus({ timeoutMs: 3000 });
    const live = status.online ? status.mounts.reduce((a, m) => a + (m.listeners || 0), 0) : null;
    const peak = db.prepare('SELECT MAX(listeners) AS peak FROM listener_stats').get().peak;
    const avg24 = db.prepare("SELECT ROUND(AVG(listeners), 1) AS avg FROM listener_stats WHERE captured_at >= datetime('now', '-1 day')").get().avg;
    const byMount = status.online
      ? status.mounts.map((m) => ({ mount: m.mount, listeners: m.listeners }))
      : [];
    res.json({ online: status.online, currentListeners: live, peakListeners: peak || 0, avg24h: avg24 || 0, byMount, historyAvailable: true });
  } catch (e) {
    res.json({ online: false, currentListeners: null, peakListeners: db.prepare('SELECT MAX(listeners) AS peak FROM listener_stats').get().peak || 0, avg24h: 0, byMount: [], historyAvailable: true, notice: 'Icecast unreachable; showing recorded history only.' });
  }
});

router.get('/stats/history', requireAuth, requireRole(...ADMIN_ROLES, 'radio_manager'), (req, res) => {
  const hours = Math.min(Math.max(int(req.query.hours, { name: 'hours', required: false, min: 1, max: 720, def: 24 }), 1), 720);
  const rows = db.prepare(`SELECT mount, listeners, captured_at AS capturedAt FROM listener_stats
                           WHERE captured_at >= datetime('now', ?) ORDER BY captured_at`).all(`-${hours} hours`);
  res.json({ hours, history: rows });
});

router.post('/stats/snapshot', requireAuth, requireRole(...ADMIN_ROLES, 'radio_manager'), async (req, res) => {
  const result = await recordListenerSnapshot({ db });
  res.json(result);
});

router.get('/logs', requireAuth, requireRole(...ADMIN_ROLES), (req, res) => {
  const kind = req.query.kind === 'system' ? 'system' : 'audit';
  const level = req.query.level ? enumVal(req.query.level, { name: 'level', values: ['info', 'warn', 'error'] }) : null;
  const limit = Math.min(int(req.query.limit, { name: 'limit', required: false, min: 1, max: 500, def: 100 }), 500);
  let rows;
  if (kind === 'system') {
    rows = level
      ? db.prepare('SELECT id, level, source, message, created_at AS createdAt FROM system_logs WHERE level = ? ORDER BY id DESC LIMIT ?').all(level, limit)
      : db.prepare('SELECT id, level, source, message, created_at AS createdAt FROM system_logs ORDER BY id DESC LIMIT ?').all(limit);
  } else {
    rows = db.prepare('SELECT id, user_id AS userId, username, action, detail, ip, created_at AS createdAt FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
  }
  res.json({ kind, logs: rows });
});

router.get('/backups', requireAuth, requireRole('super_admin', 'administrator'), (req, res) => {
  res.json({ backups: listBackups(), backupDir: config.backupDir });
});

router.post('/backups', requireAuth, requireRole('super_admin', 'administrator'), (req, res) => {
  const label = str(req.body.label || '', { name: 'label', required: false, allowEmpty: true, max: 40 });
  const backup = createBackup(label);
  audit({ userId: req.session.userId, username: req.session.username, action: 'backup_created', detail: { name: backup.name }, ip: req.ip });
  res.status(201).json({ ok: true, name: backup.name, meta: backup.meta });
});

router.use(errorHandler);
module.exports = router;
