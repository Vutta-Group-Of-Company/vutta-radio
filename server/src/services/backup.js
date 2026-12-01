'use strict';

const fs = require('fs');
const path = require('path');
const { db } = require('../db');
const config = require('../config');

function createBackup(label = '') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeLabel = String(label).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  const name = `vutta-backup-${stamp}${safeLabel ? '-' + safeLabel : ''}`;
  const dir = path.join(config.backupDir, name);
  fs.mkdirSync(dir, { recursive: true });

  const dbBackup = path.join(dir, 'database.db');
  const conn = db.backup ? null : null; // node:sqlite has no online backup API yet; use VACUUM INTO
  db.prepare("VACUUM INTO ?").run(dbBackup);

  const meta = {
    created_at: new Date().toISOString(),
    name,
    label: safeLabel || null,
    includes: ['database.db', 'playlists/', 'content.json']
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));

  try {
    if (fs.existsSync(config.playlistDir)) copyDir(config.playlistDir, path.join(dir, 'playlists'));
  } catch (_) { /* playlists optional */ }

  const content = db.prepare('SELECT page, section, content FROM site_content').all();
  fs.writeFileSync(path.join(dir, 'content.json'), JSON.stringify(content, null, 2));

  return { name, dir, meta };
}

function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir)
    .filter((d) => fs.existsSync(path.join(config.backupDir, d, 'meta.json')))
    .map((d) => {
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(config.backupDir, d, 'meta.json'), 'utf8'));
        return { name: d, created_at: meta.created_at, label: meta.label };
      } catch (_) {
        return { name: d, created_at: null, label: null };
      }
    })
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

module.exports = { createBackup, listBackups };
