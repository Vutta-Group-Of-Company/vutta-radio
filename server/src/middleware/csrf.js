'use strict';

const MANAGING_ROLES = new Set(['super_admin', 'administrator', 'radio_manager']);

function csrfMiddleware(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (!req.session) return next();
  if (!MANAGING_ROLES.has(req.session.role)) return next();

  const token = req.headers['x-csrf-token'] || (req.body && req.body._csrf);
  if (!token || typeof token !== 'string' || token !== req.session.csrfToken) {
    return res.status(403).json({ error: 'Invalid CSRF token' });
  }
  next();
}

module.exports = { csrfMiddleware };
