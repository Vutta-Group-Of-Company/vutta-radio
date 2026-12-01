'use strict';

const crypto = require('crypto');
const { db } = require('../db');

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEYLEN = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }).toString('hex');
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const [, n, r, p, salt, expected] = parts;
    const actual = crypto.scryptSync(password, salt, KEYLEN, {
      N: parseInt(n, 10), r: parseInt(r, 10), p: parseInt(p, 10)
    }).toString('hex');
    const a = Buffer.from(actual, 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (_) {
    return false;
  }
}

const ROLES = ['super_admin', 'administrator', 'radio_manager', 'rj'];
const ROLE_LABELS = {
  super_admin: 'Super Administrator',
  administrator: 'Administrator',
  radio_manager: 'Radio Manager',
  rj: 'RJ / Presenter'
};

function createSession(userId, { ip = null, userAgent = null, ttlHours = 12 } = {}) {
  const id = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(24).toString('hex');
  const expires = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('INSERT INTO sessions (id, user_id, csrf_token, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, userId, csrf, expires, ip, userAgent ? String(userAgent).slice(0, 200) : null);
  return { id, csrf, expiresAt: expires };
}

function getSession(id) {
  if (!id || typeof id !== 'string' || id.length > 128) return null;
  const row = db.prepare(`
    SELECT s.id, s.csrf_token AS csrfToken, s.expires_at AS expiresAt, s.user_id AS userId,
           u.username, u.role, u.display_name AS displayName, u.is_active AS isActive, u.email
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ?`).get(id);
  if (!row) return null;
  if (row.expiresAt < new Date().toISOString().replace('T', ' ').slice(0, 19)) {
    destroySession(id);
    return null;
  }
  if (!row.isActive) return null;
  return row;
}

function destroySession(id) {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
}

function purgeExpiredSessions() {
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
}

module.exports = { hashPassword, verifyPassword, createSession, getSession, destroySession, purgeExpiredSessions, ROLES, ROLE_LABELS };
