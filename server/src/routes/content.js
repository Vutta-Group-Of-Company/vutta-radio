'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { str, enumVal, errorHandler } = require('../middleware/validate');

const router = express.Router();

const PAGES = ['home', 'about', 'programmes', 'contact', 'privacy', 'terms'];

router.get('/content/:page', (req, res) => {
  const page = enumVal(req.params.page, { name: 'page', values: PAGES });
  const rows = db.prepare('SELECT section, content, updated_at AS updatedAt FROM site_content WHERE page = ?').all(page);
  res.json({ page, sections: Object.fromEntries(rows.map((r) => [r.section, r.content])) });
});

router.put('/content/:page', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const page = enumVal(req.params.page, { name: 'page', values: PAGES });
  const sections = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
  if (!sections) return res.status(400).json({ error: 'Validation failed', fields: { body: 'Must be a JSON object of section -> content' } });
  const updated = [];
  for (const [section, value] of Object.entries(sections).slice(0, 50)) {
    const s = str(section, { name: 'section', max: 80, pattern: /^[a-z0-9_]+$/ });
    const content = str(value, { name: s, required: false, allowEmpty: true, max: 20000 });
    db.prepare(`INSERT INTO site_content (page, section, content, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
                ON CONFLICT(page, section) DO UPDATE SET content = excluded.content, updated_by = excluded.updated_by, updated_at = datetime('now')`)
      .run(page, s, content, req.session.userId);
    updated.push(s);
  }
  audit({ userId: req.session.userId, username: req.session.username, action: 'content_updated', detail: { page, sections: updated }, ip: req.ip });
  const rows = db.prepare('SELECT section, content, updated_at AS updatedAt FROM site_content WHERE page = ?').all(page);
  res.json({ page, sections: Object.fromEntries(rows.map((r) => [r.section, r.content])) });
});

router.use(errorHandler);
module.exports = router;
