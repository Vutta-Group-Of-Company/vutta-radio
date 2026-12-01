'use strict';

const express = require('express');
const crypto = require('crypto');
const { db, audit } = require('../db');
const config = require('../config');
const { hashPassword, verifyPassword, createSession, destroySession, purgeExpiredSessions } = require('../utils/auth');
const { requireAuth } = require('../middleware/session');
const { setSessionCookie, clearSessionCookie } = require('../middleware/http');
const { str, email, int, errorHandler } = require('../middleware/validate');
const { authLimiter } = require('../middleware/limiters');

const router = express.Router();

router.post('/login', authLimiter, (req, res) => {
  const username = str(req.body.username, { name: 'username', max: 100 });
  const password = str(req.body.password, { name: 'password', max: 200 });
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  const ok = user && user.is_active && verifyPassword(password, user.password_hash);
  audit({ userId: user ? user.id : null, username, action: ok ? 'login_success' : 'login_failed', ip: req.ip });
  if (!ok) {
    return res.status(401).json({ error: 'Invalid username or password' });
  }
  purgeExpiredSessions();
  const session = createSession(user.id, {
    ip: req.ip,
    userAgent: req.headers['user-agent'],
    ttlHours: config.sessionTtlHours
  });
  setSessionCookie(res, session.id, { secure: req.secure });
  res.json({
    user: { id: user.id, username: user.username, role: user.role, displayName: user.display_name },
    csrfToken: session.csrf
  });
});

router.post('/logout', (req, res) => {
  if (req.cookies.vutta_session) {
    destroySession(req.cookies.vutta_session);
    audit({ userId: req.session ? req.session.userId : null, username: req.session ? req.session.username : null, action: 'logout', ip: req.ip });
  }
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: req.session.userId,
      username: req.session.username,
      role: req.session.role,
      displayName: req.session.displayName
    },
    csrfToken: req.session.csrfToken
  });
});

router.post('/change-password', requireAuth, (req, res) => {
  const current = str(req.body.currentPassword, { name: 'currentPassword', max: 200 });
  const next = str(req.body.newPassword, { name: 'newPassword', min: 10, max: 200 });
  if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) {
    return res.status(400).json({ error: 'Validation failed', fields: { newPassword: 'Must contain letters and numbers' } });
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.session.userId);
  if (!user || !verifyPassword(current, user.password_hash)) {
    return res.status(400).json({ error: 'Validation failed', fields: { currentPassword: 'Current password is incorrect' } });
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(hashPassword(next), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(user.id, req.session.id);
  audit({ userId: user.id, username: user.username, action: 'password_changed', ip: req.ip });
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
