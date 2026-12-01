'use strict';

const express = require('express');
const { db, audit } = require('../db');
const config = require('../config');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, errorHandler } = require('../middleware/validate');

const router = express.Router();

const EDITABLE_KEYS = ['station_name', 'tagline', 'description', 'stream_url', 'contact_email', 'contact_phone', 'address', 'social_facebook', 'social_instagram', 'social_youtube', 'social_x', 'social_whatsapp', 'timezone', 'default_language'];

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM station_settings').all();
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    station_name: map.station_name || 'VUTTA RADIO',
    tagline: map.tagline || 'Your Voice, Your Music, Your World.',
    description: map.description || '',
    stream_url: map.stream_url || config.streamUrl(),
    contact_email: map.contact_email || '',
    contact_phone: map.contact_phone || '',
    address: map.address || '',
    social_facebook: map.social_facebook || '',
    social_instagram: map.social_instagram || '',
    social_youtube: map.social_youtube || '',
    social_x: map.social_x || '',
    social_whatsapp: map.social_whatsapp || '',
    timezone: map.timezone || 'Asia/Kolkata',
    default_language: map.default_language || 'Bengali'
  };
}

router.get('/station', (req, res) => {
  res.json(getSettings());
});

router.put('/station', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const body = req.body || {};
  const updates = [];
  for (const key of EDITABLE_KEYS) {
    if (body[key] === undefined) continue;
    const value = str(body[key], { name: key, required: false, allowEmpty: true, max: 2000 });
    updates.push([key, value]);
  }
  for (const [key, value] of updates) {
    db.prepare(`INSERT INTO station_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
                ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`).run(key, value);
  }
  if (updates.length) {
    audit({ userId: req.session.userId, username: req.session.username, action: 'station_updated', detail: { keys: updates.map((u) => u[0]) }, ip: req.ip });
  }
  res.json(getSettings());
});

router.use(errorHandler);
module.exports = router;
