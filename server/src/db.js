'use strict';

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

config.ensureDirs();

const db = new DatabaseSync(config.dbFile);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function userVersion() {
  const row = db.prepare('PRAGMA user_version').get();
  return row.user_version;
}

function setUserVersion(v) {
  const n = parseInt(v, 10);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Invalid user_version: ${v}`);
  db.exec(`PRAGMA user_version = ${n}`);
}

function listMigrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+[_\w]*\.sql$/.test(f))
    .sort();
}

function migrate({ quiet = false } = {}) {
  const applied = [];
  const current = userVersion();
  const files = listMigrationFiles();
  files.forEach((file, idx) => {
    const version = idx + 1;
    if (version <= current) return;
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    db.exec('BEGIN');
    try {
      db.exec(sql);
      setUserVersion(version);
      db.exec('COMMIT');
      applied.push(file);
      if (!quiet) console.log(`[migrate] applied ${file}`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    }
  });
  return applied;
}

function log(level, source, message) {
  try {
    db.prepare('INSERT INTO system_logs (level, source, message) VALUES (?, ?, ?)').run(level, source, String(message).slice(0, 2000));
  } catch (_) { /* logging must never crash the app */ }
}

function audit({ userId = null, username = null, action, detail = null, ip = null }) {
  try {
    db.prepare('INSERT INTO audit_logs (user_id, username, action, detail, ip) VALUES (?, ?, ?, ?, ?)')
      .run(userId, username, action, detail ? JSON.stringify(detail).slice(0, 2000) : null, ip);
  } catch (_) { /* ignore */ }
}

migrate({ quiet: true });

module.exports = { db, migrate, log, audit, userVersion };
