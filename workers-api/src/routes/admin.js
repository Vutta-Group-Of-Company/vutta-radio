import { json, HttpError } from '../http.js';
import { enumVal } from '../validate.js';
import { audit } from '../audit.js';

const ADMIN = ['super_admin', 'administrator'];
const RESTORABLE = ['station_settings', 'site_content', 'programmes', 'schedule_slots', 'presenters', 'playlists', 'tracks', 'playlist_tracks', 'podcasts'];

export function register(router) {
  router.get('/api/admin/stats', async (ctx) => {
    const db = ctx.env.DB;
    const count = async (sql) => Number((await db.prepare(sql).first()).n);
    return json({
      users: await count('SELECT COUNT(*) AS n FROM users'),
      programmes: await count('SELECT COUNT(*) AS n FROM programmes WHERE is_active = 1'),
      schedule_slots: await count('SELECT COUNT(*) AS n FROM schedule_slots'),
      playlists: await count('SELECT COUNT(*) AS n FROM playlists WHERE is_active = 1'),
      tracks: await count('SELECT COUNT(*) AS n FROM tracks'),
      podcasts_published: await count('SELECT COUNT(*) AS n FROM podcasts WHERE published = 1'),
      rjs: await count('SELECT COUNT(*) AS n FROM presenters WHERE is_active = 1'),
      contact_new: await count("SELECT COUNT(*) AS n FROM contact_messages WHERE status = 'new'"),
      listener_connects_24h: await count("SELECT COUNT(*) AS n FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-1 day')"),
      generated_at: new Date().toISOString()
    });
  }, { roles: ADMIN });

  router.get('/api/admin/logs', async (ctx) => {
    const kind = enumVal(ctx.query, 'kind', ['audit', 'system'], { optional: true, fallback: 'audit' });
    const limit = Math.min(Math.max(Number(ctx.query.limit || 100), 1), 500);
    if (kind === 'audit') {
      const rows = await ctx.env.DB.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').bind(limit).all();
      return json({ kind, entries: rows.results || [] });
    }
    const rows = await ctx.env.DB.prepare('SELECT * FROM system_logs ORDER BY id DESC LIMIT ?').bind(limit).all();
    return json({ kind, entries: rows.results || [] });
  }, { roles: ADMIN });

  router.get('/api/admin/backup', async (ctx) => {
    const db = ctx.env.DB;
    const tables = {};
    for (const t of RESTORABLE.concat(['users', 'contact_messages', 'listener_events', 'audit_logs', 'system_logs'])) {
      const rows = await db.prepare(`SELECT * FROM ${t}`).all();
      tables[t] = rows.results || [];
    }
    await audit(ctx.env, ctx.auth.user, 'backup_export', Object.entries(tables).map(([t, r]) => `${t}:${r.length}`).join(' '), ctx.ip);
    const payload = { format: 'vutta-radio-backup', version: 1, exported_at: new Date().toISOString(), tables };
    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="vutta-radio-backup-${new Date().toISOString().slice(0, 10)}.json"`
      }
    });
  }, { roles: ADMIN });

  router.post('/api/admin/restore', async (ctx) => {
    if (!ctx.body || ctx.body.format !== 'vutta-radio-backup' || typeof ctx.body.tables !== 'object') {
      throw new HttpError(400, 'validation_error', 'Body must be a vutta-radio-backup JSON export');
    }
    const db = ctx.env.DB;
    const restored = {};
    for (const table of RESTORABLE) {
      const rows = ctx.body.tables[table];
      if (!Array.isArray(rows)) continue;
      if (!rows.length) { restored[table] = 0; continue; }
      if (!Array.isArray(await checkColumns(db, table, rows[0]))) {
        throw new HttpError(400, 'validation_error', `Backup table "${table}" has unknown columns`);
      }
    }
    const notes = [];
    for (const table of RESTORABLE) {
      const rows = ctx.body.tables[table];
      if (!Array.isArray(rows) || !rows.length) continue;
      const cols = Object.keys(rows[0]);
      const existing = await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first();
      if (Number(existing.n) > 0) {
        notes.push(`${table} not empty (${existing.n} rows) — rows upserted by id`);
      }
      for (const row of rows) {
        const keys = cols.filter((c) => c in row);
        const placeholders = keys.map((k) => {
          if (k === 'id') return `excluded.id`;
          return `excluded.${k}`;
        });
        await db.prepare(
          `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})
           ON CONFLICT(id) DO UPDATE SET ${keys.filter((k) => k !== 'id').map((k) => `${k} = excluded.${k}`).join(', ')}`
        ).bind(...keys.map((k) => row[k] ?? null)).run();
      }
      restored[table] = rows.length;
    }
    await audit(ctx.env, ctx.auth.user, 'backup_restore', JSON.stringify(restored), ctx.ip);
    return json({ ok: true, restored, notes });
  }, { roles: ADMIN });
}

async function checkColumns(db, table, sampleRow) {
  const known = {
    station_settings: ['key', 'value', 'updated_at'],
    site_content: ['page', 'section', 'content', 'updated_by', 'updated_at'],
    programmes: ['id', 'title', 'slug', 'description', 'host_rj_id', 'language', 'artwork', 'is_active', 'created_at', 'updated_at'],
    schedule_slots: ['id', 'programme_id', 'playlist_id', 'day_of_week', 'start_time', 'end_time', 'live_rj_id', 'is_live', 'created_at'],
    presenters: ['id', 'user_id', 'name', 'bio', 'photo', 'shows', 'social_links', 'is_active', 'created_at'],
    playlists: ['id', 'name', 'slug', 'mode', 'crossfade_seconds', 'is_fallback', 'is_active', 'created_at', 'updated_at'],
    tracks: ['id', 'title', 'artist', 'album', 'media_url', 'duration_seconds', 'play_count', 'created_by', 'created_at'],
    playlist_tracks: ['playlist_id', 'track_id', 'position'],
    podcasts: ['id', 'title', 'slug', 'description', 'audio_url', 'duration_seconds', 'episode_number', 'language', 'published', 'created_by', 'created_at', 'updated_at']
  };
  const allowed = known[table] || [];
  const bad = Object.keys(sampleRow).filter((k) => !allowed.includes(k));
  if (bad.length) throw new HttpError(400, 'validation_error', `Unknown columns in "${table}": ${bad.join(', ')}`);
  return allowed;
}
