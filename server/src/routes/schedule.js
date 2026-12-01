'use strict';

const express = require('express');
const { db, audit } = require('../db');
const { requireAuth, requireRole, MANAGER_ROLES } = require('../middleware/session');
const { int, bool, time, enumVal, errorHandler } = require('../middleware/validate');

const router = express.Router();

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function rowToSlot(r) {
  return {
    id: r.id, programmeId: r.programme_id, programmeTitle: r.programme_title,
    playlistId: r.playlist_id, playlistName: r.playlist_name,
    dayOfWeek: r.day_of_week, dayName: DAYS[r.day_of_week],
    startTime: r.start_time, endTime: r.end_time,
    isLive: !!r.is_live, liveRjId: r.live_rj_id, liveRjName: r.live_rj_name || null
  };
}

const SLOT_SELECT = `
  SELECT s.*, p.title AS programme_title, pl.name AS playlist_name, u.display_name AS live_rj_name
  FROM schedule_slots s
  JOIN programmes p ON p.id = s.programme_id
  LEFT JOIN playlists pl ON pl.id = s.playlist_id
  LEFT JOIN users u ON u.id = s.live_rj_id`;

function validateTimes(start, end) {
  return start < end;
}

router.get('/schedule', (req, res) => {
  const rows = db.prepare(`${SLOT_SELECT} ORDER BY s.day_of_week, s.start_time`).all();
  res.json({ schedule: rows.map(rowToSlot) });
});

router.get('/schedule/now-next', (req, res) => {
  const now = new Date();
  const ist = new Date(now.getTime() + (5.5 * 60 + now.getTimezoneOffset()) * 60000);
  const day = ist.getUTCDay();
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const toMin = (t) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3, 5), 10);
  const rows = db.prepare(`${SLOT_SELECT} ORDER BY s.day_of_week, s.start_time`).all().map(rowToSlot);

  let current = null;
  for (const s of rows) {
    if (s.dayOfWeek === day && toMin(s.startTime) <= minutes && minutes < toMin(s.endTime)) {
      current = s;
      break;
    }
  }
  let next = null;
  for (let offset = 0; offset <= 7 && !next; offset++) {
    const d = (day + offset) % 7;
    for (const s of rows) {
      if (s.dayOfWeek !== d) continue;
      if (offset === 0 && toMin(s.startTime) <= minutes) continue;
      next = { ...s, dayOffset: offset };
      break;
    }
  }
  res.json({
    now: {
      day: DAYS[day], time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
      programme: current
    },
    next: next ? { ...next, startsIn: next.dayOffset * 1440 + toMin(next.startTime) - minutes } : null
  });
});

router.post('/schedule', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const programmeId = int(req.body.programmeId, { name: 'programmeId', min: 1 });
  const programme = db.prepare('SELECT id FROM programmes WHERE id = ?').get(programmeId);
  if (!programme) return res.status(404).json({ error: 'Programme not found' });
  const dayOfWeek = int(req.body.dayOfWeek, { name: 'dayOfWeek', min: 0, max: 6 });
  const startTime = time(req.body.startTime, { name: 'startTime' });
  const endTime = time(req.body.endTime, { name: 'endTime' });
  if (!validateTimes(startTime, endTime)) {
    return res.status(400).json({ error: 'Validation failed', fields: { endTime: 'End time must be after start time' } });
  }
  let playlistId = int(req.body.playlistId, { name: 'playlistId', required: false, min: 1, def: null });
  if (playlistId && !db.prepare('SELECT id FROM playlists WHERE id = ?').get(playlistId)) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const isLive = bool(req.body.isLive, { name: 'isLive', def: false });
  let liveRjId = int(req.body.liveRjId, { name: 'liveRjId', required: false, min: 1, def: null });
  if (liveRjId && !db.prepare("SELECT id FROM users WHERE id = ? AND role = 'rj'").get(liveRjId)) {
    return res.status(404).json({ error: 'RJ user not found' });
  }
  if (!isLive) liveRjId = null;

  const clash = db.prepare(`SELECT id FROM schedule_slots
    WHERE day_of_week = ? AND NOT (end_time <= ? OR start_time >= ?)`).get(dayOfWeek, startTime, endTime);
  if (clash) {
    return res.status(409).json({ error: 'This slot overlaps an existing programme in the schedule' });
  }
  const info = db.prepare('INSERT INTO schedule_slots (programme_id, playlist_id, day_of_week, start_time, end_time, live_rj_id, is_live) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(programmeId, playlistId, dayOfWeek, startTime, endTime, liveRjId, isLive ? 1 : 0);
  audit({ userId: req.session.userId, username: req.session.username, action: 'schedule_slot_created', detail: { id: Number(info.lastInsertRowid) }, ip: req.ip });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

router.patch('/schedule/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const slot = db.prepare('SELECT * FROM schedule_slots WHERE id = ?').get(id);
  if (!slot) return res.status(404).json({ error: 'Schedule slot not found' });
  const updates = {};
  if (req.body.dayOfWeek !== undefined) updates.day_of_week = int(req.body.dayOfWeek, { name: 'dayOfWeek', min: 0, max: 6 });
  if (req.body.startTime !== undefined) updates.start_time = time(req.body.startTime, { name: 'startTime' });
  if (req.body.endTime !== undefined) updates.end_time = time(req.body.endTime, { name: 'endTime' });
  if (req.body.playlistId !== undefined) updates.playlist_id = int(req.body.playlistId, { name: 'playlistId', required: false, min: 1, def: null });
  if (req.body.isLive !== undefined) {
    updates.is_live = bool(req.body.isLive, { name: 'isLive' }) ? 1 : 0;
    if (!updates.is_live) updates.live_rj_id = null;
  }
  if (req.body.liveRjId !== undefined) {
    updates.live_rj_id = int(req.body.liveRjId, { name: 'liveRjId', required: false, min: 1, def: null });
    if (updates.live_rj_id) updates.is_live = 1;
  }
  const start = updates.start_time || slot.start_time;
  const end = updates.end_time || slot.end_time;
  if (!validateTimes(start, end)) {
    return res.status(400).json({ error: 'Validation failed', fields: { endTime: 'End time must be after start time' } });
  }
  const day = updates.day_of_week !== undefined ? updates.day_of_week : slot.day_of_week;
  const clash = db.prepare(`SELECT id FROM schedule_slots
    WHERE day_of_week = ? AND id != ? AND NOT (end_time <= ? OR start_time >= ?)`).get(day, id, start, end);
  if (clash) {
    return res.status(409).json({ error: 'This slot overlaps an existing programme in the schedule' });
  }
  const keys = Object.keys(updates);
  if (keys.length) {
    db.prepare(`UPDATE schedule_slots SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => updates[k]), id);
    audit({ userId: req.session.userId, username: req.session.username, action: 'schedule_slot_updated', detail: { id, keys }, ip: req.ip });
  }
  res.json({ ok: true });
});

router.delete('/schedule/:id', requireAuth, requireRole(...MANAGER_ROLES), (req, res) => {
  const id = int(req.params.id, { name: 'id', min: 1 });
  const slot = db.prepare('SELECT id FROM schedule_slots WHERE id = ?').get(id);
  if (!slot) return res.status(404).json({ error: 'Schedule slot not found' });
  db.prepare('DELETE FROM schedule_slots WHERE id = ?').run(id);
  audit({ userId: req.session.userId, username: req.session.username, action: 'schedule_slot_deleted', detail: { id }, ip: req.ip });
  res.json({ ok: true });
});

router.use(errorHandler);
module.exports = router;
