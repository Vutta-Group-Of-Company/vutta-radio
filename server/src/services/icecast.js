'use strict';

const config = require('../config');

function statusUrl() {
  return `http://${config.icecast.host}:${config.icecast.port}/status-json.xsl`;
}

async function fetchIcecastStatus({ timeoutMs = 4000, fetchImpl = global.fetch } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(statusUrl(), { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Icecast status HTTP ${res.status}`);
    return parseIcecastStatus(await res.json());
  } finally {
    clearTimeout(t);
  }
}

function parseIcecastStatus(payload) {
  const icestats = payload && payload.icestats;
  if (!icestats) {
    return { online: false, mounts: [] };
  }
  let sources = icestats.source || [];
  if (!Array.isArray(sources)) sources = [sources];
  const mounts = sources.map((s) => ({
    mount: s.mount || null,
    title: s.title || null,
    artist: s.artist || null,
    listeners: typeof s.listeners === 'number' ? s.listeners : 0,
    bitrate: s.bitrate || null,
    serverName: s.server_name || null,
    serverDescription: s.server_description || null,
    genre: s.genre || null
  }));
  return { online: true, mounts };
}

function nowPlayingFromStatus(status) {
  if (!status.online) return { online: false, nowPlaying: null };
  const live = status.mounts.find((m) => m.mount === config.icecast.mounts.live);
  const autodj = status.mounts.find((m) => m.mount === config.icecast.mounts.autodj);
  const active = live && (live.listeners > 0 || live.title) ? live : (autodj || live || status.mounts[0]);
  if (!active) return { online: false, nowPlaying: null };
  const isLive = active === live;
  return {
    online: true,
    isLive,
    mount: active.mount,
    artist: active.artist,
    title: active.title,
    listeners: status.mounts.reduce((acc, m) => acc + (m.listeners || 0), 0)
  };
}

async function recordListenerSnapshot({ db }) {
  const status = await fetchIcecastStatus().catch(() => null);
  if (!status || !status.online) return { recorded: false };
  const total = status.mounts.reduce((acc, m) => acc + (m.listeners || 0), 0);
  for (const m of status.mounts) {
    db.prepare('INSERT INTO listener_stats (mount, listeners) VALUES (?, ?)').run(m.mount || 'unknown', m.listeners || 0);
  }
  return { recorded: true, total };
}

module.exports = { statusUrl, fetchIcecastStatus, parseIcecastStatus, nowPlayingFromStatus, recordListenerSnapshot };
