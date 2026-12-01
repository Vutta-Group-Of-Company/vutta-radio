'use strict';

const path = require('path');
const os = require('os');
const fs = require('fs');

function makeTempEnv(t, { authMax = 100 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vutta-test-'));
  process.env.DB_FILE = path.join(dir, 'test.db');
  process.env.MEDIA_ROOT = path.join(dir, 'media');
  process.env.MUSIC_DIR = path.join(dir, 'music');
  process.env.PLAYLIST_DIR = path.join(dir, 'playlists');
  process.env.BACKUP_DIR = path.join(dir, 'backups');
  process.env.SESSION_SECRET = 'test-secret-0123456789abcdef0123456789abcdef';
  process.env.RATE_LIMIT_AUTH_MAX = String(authMax);
  process.env.NODE_ENV = 'test';

  // Purge every cached server module so config/db reconnect to the temp env.
  const srcDir = path.resolve(__dirname, '..', 'src');
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(srcDir)) delete require.cache[key];
  }
  require('../src/config');
  require('../src/db');
  return dir;
}

async function startServer(t) {
  const config = require('../src/config');
  config.ensureDirs();
  const { createApp } = require('../src/app');
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  return { server, base, config };
}

async function login(base, username, password) {
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  const cookie = (res.headers.get('set-cookie') || '').split(';')[0];
  const body = await res.json();
  return { res, body, cookie, csrf: body.csrfToken };
}

async function request(base, method, urlPath, { cookie, csrf, body, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.Cookie = cookie;
  if (csrf) h['X-CSRF-Token'] = csrf;
  if (body !== undefined && !(body instanceof Buffer)) h['Content-Type'] = 'application/json';
  const res = await fetch(`${base}/api${urlPath}`, {
    method,
    headers: h,
    body: body instanceof Buffer ? body : body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch (_) { /* empty */ }
  return { res, data };
}

function makeWav(seconds = 0.2, rate = 44100) {
  const samples = Math.floor(rate * seconds);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples; i++) {
    const v = Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000);
    buf.writeInt16LE(v, 44 + i * 2);
  }
  return buf;
}

module.exports = { makeTempEnv, startServer, login, request, makeWav };
