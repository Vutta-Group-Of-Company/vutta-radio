'use strict';

const { getSession } = require('../utils/auth');

function sessionMiddleware(req, res, next) {
  const cookies = parseCookies(req.headers.cookie);
  req.cookies = cookies;
  req.session = getSession(cookies.vutta_session) || null;
  next();
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function requireAuth(req, res, next) {
  if (!req.session) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session) return res.status(401).json({ error: 'Authentication required' });
    if (!roles.includes(req.session.role)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}

const ADMIN_ROLES = ['super_admin', 'administrator'];
const MANAGER_ROLES = [...ADMIN_ROLES, 'radio_manager'];

module.exports = { sessionMiddleware, requireAuth, requireRole, ADMIN_ROLES, MANAGER_ROLES, parseCookies };
