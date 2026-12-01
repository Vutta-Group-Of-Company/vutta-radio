'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function requireEnv(name, fallback) {
  const v = process.env[name];
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    return undefined;
  }
  return v;
}

function generateSecret() {
  return crypto.randomBytes(48).toString('hex');
}

const envPath = path.join(ROOT, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const config = {
  env: requireEnv('NODE_ENV', 'development'),
  port: parseInt(requireEnv('PORT', '3000'), 10),
  publicUrl: requireEnv('PUBLIC_URL', 'http://localhost:3000'),

  dbFile: requireEnv('DB_FILE', path.join(ROOT, 'data', 'vutta-radio.db')),

  sessionTtlHours: parseInt(requireEnv('SESSION_TTL_HOURS', '12'), 10),
  secretFile: requireEnv('SECRET_FILE', path.join(ROOT, 'data', '.session-secret')),

  dataDir: requireEnv('MEDIA_ROOT', path.join(ROOT, 'data')),
  musicDir: requireEnv('MUSIC_DIR', path.join(ROOT, 'data', 'music')),
  playlistDir: requireEnv('PLAYLIST_DIR', path.join(ROOT, 'data', 'playlists')),
  backupDir: requireEnv('BACKUP_DIR', path.join(ROOT, '..', 'backups')),

  maxUploadBytes: parseInt(requireEnv('MAX_UPLOAD_MB', '80'), 10) * 1024 * 1024,

  icecast: {
    enabled: requireEnv('ICECAST_ENABLED', 'true') === 'true',
    host: requireEnv('ICECAST_HOST', '127.0.0.1'),
    port: parseInt(requireEnv('ICECAST_PORT', '8000'), 10),
    publicHost: requireEnv('ICECAST_PUBLIC_HOST', 'localhost'),
    publicPort: parseInt(requireEnv('ICECAST_PUBLIC_PORT', '8000'), 10),
    publicProto: requireEnv('ICECAST_PUBLIC_PROTO', 'http'),
    adminUser: requireEnv('ICECAST_ADMIN_USER', 'admin'),
    adminPassword: requireEnv('ICECAST_ADMIN_PASSWORD', ''),
    mounts: {
      autodj: requireEnv('ICECAST_MOUNT_AUTODJ', '/autodj'),
      live: requireEnv('ICECAST_MOUNT_LIVE', '/live')
    }
  },

  rateLimit: {
    windowMs: parseInt(requireEnv('RATE_LIMIT_WINDOW_MS', '60000'), 10),
    authMax: parseInt(requireEnv('RATE_LIMIT_AUTH_MAX', '10'), 10),
    apiMax: parseInt(requireEnv('RATE_LIMIT_API_MAX', '300'), 10),
    contactMax: parseInt(requireEnv('RATE_LIMIT_CONTACT_MAX', '5'), 10),
    listenerMax: parseInt(requireEnv('RATE_LIMIT_LISTENER_MAX', '120'), 10)
  },

  streamUrl() {
    const m = this.icecast;
    return `${m.publicProto}://${m.publicHost}:${m.publicPort}${m.mounts.live}`;
  },

  ensureDirs() {
    for (const dir of [this.dataDir, this.musicDir, this.playlistDir, this.backupDir, path.dirname(this.dbFile)]) {
      fs.mkdirSync(dir, { recursive: true });
    }
  },

  sessionSecret() {
    if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 32) {
      return process.env.SESSION_SECRET;
    }
    try {
      if (fs.existsSync(this.secretFile)) {
        const s = fs.readFileSync(this.secretFile, 'utf8').trim();
        if (s.length >= 32) return s;
      }
      const s = generateSecret();
      fs.writeFileSync(this.secretFile, s, { mode: 0o600 });
      return s;
    } catch (e) {
      return generateSecret();
    }
  }
};

module.exports = config;
