'use strict';

const express = require('express');
const net = require('net');
const { db, audit, log } = require('../db');
const config = require('../config');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { fetchIcecastStatus, nowPlayingFromStatus } = require('../services/icecast');
const { str, enumVal, errorHandler } = require('../middleware/validate');

const router = express.Router();

function telnetConfig() {
  return {
    host: process.env.LIQUIDSOAP_TELNET_HOST || '127.0.0.1',
    port: parseInt(process.env.LIQUIDSOAP_TELNET_PORT || '1234', 10)
  };
}

function liquidsoapCommand(command, { timeoutMs = 3000 } = {}) {
  const { host, port } = telnetConfig();
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let out = '';
    const done = (result) => {
      try { socket.destroy(); } catch (_) { /* already closed */ }
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => socket.write(`${command}\nquit\n`));
    socket.on('data', (d) => { out += d.toString('utf8'); });
    socket.on('timeout', () => done({ ok: false, error: 'Liquidsoap telnet connection timed out', output: out }));
    socket.on('error', (e) => done({ ok: false, error: `Cannot reach Liquidsoap telnet (${e.message}). AutoDJ may not be running on this host.` }));
    socket.on('close', () => done({ ok: true, output: out.trim() }));
  });
}

function currentOnAir() {
  const now = new Date();
  const ist = new Date(now.getTime() + (5.5 * 60 + now.getTimezoneOffset()) * 60000);
  const day = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const toMin = (t) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3, 5), 10);
  const slot = db.prepare(`
    SELECT s.*, p.title AS programme_title, u.display_name AS rj_name
    FROM schedule_slots s JOIN programmes p ON p.id = s.programme_id
    LEFT JOIN users u ON u.id = s.live_rj_id
    WHERE s.day_of_week = ? AND s.start_time <= ? AND s.end_time > ?
    ORDER BY s.start_time LIMIT 1`).get(String(day), `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`);
  return slot || null;
}

router.get('/now-playing', async (req, res) => {
  const slot = currentOnAir();
  try {
    const status = await fetchIcecastStatus({ timeoutMs: 3000 });
    const np = nowPlayingFromStatus(status);
    res.json({
      online: np.online,
      isLive: np.isLive || false,
      artist: np.artist || null,
      title: np.title || null,
      listeners: np.listeners || 0,
      streamUrl: config.streamUrl(),
      programme: slot ? { title: slot.programme_title, isLive: !!slot.is_live, rj: slot.rj_name || null } : null
    });
  } catch (e) {
    log('warn', 'icecast', `Status unavailable: ${e.message}`);
    res.json({
      online: false, isLive: false, artist: null, title: null, listeners: 0,
      streamUrl: config.streamUrl(),
      programme: slot ? { title: slot.programme_title, isLive: !!slot.is_live, rj: slot.rj_name || null } : null,
      notice: 'Stream server is not reachable. The station is currently offline.'
    });
  }
});

router.get('/autodj/status', requireAuth, (req, res) => {
  res.json({ telnet: telnetConfig() });
});

router.post('/autodj/command', requireAuth, requireRole(...MANAGER_ROLES), async (req, res) => {
  const command = str(req.body.command, { name: 'command', max: 200, pattern: /^[a-z0-9_.]+(\s+[a-z0-9_.]+)?$/i });
  const allowed = ['help', 'autodj.get_status', 'autodj.skip', 'autodj.start', 'autodj.stop', 'version', 'uptime'];
  if (!allowed.includes(command)) {
    return res.status(400).json({ error: `Command not allowed. Permitted: ${allowed.join(', ')}` });
  }
  const result = await liquidsoapCommand(command);
  audit({ userId: req.session.userId, username: req.session.username, action: 'autodj_command', detail: { command, ok: result.ok }, ip: req.ip });
  if (!result.ok) return res.status(502).json({ error: result.error });
  res.json({ ok: true, output: result.output });
});

router.post('/autodj/skip', requireAuth, requireRole(...MANAGER_ROLES), async (req, res) => {
  const result = await liquidsoapCommand('autodj.skip');
  audit({ userId: req.session.userId, username: req.session.username, action: 'autodj_skip', detail: { ok: result.ok }, ip: req.ip });
  if (!result.ok) return res.status(502).json({ error: result.error });
  res.json({ ok: true, output: result.output });
});

router.use(errorHandler);
module.exports = router;
