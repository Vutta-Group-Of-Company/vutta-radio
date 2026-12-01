import { json, HttpError } from '../http.js';
import { str, enumVal } from '../validate.js';
import { enforce } from '../ratelimit.js';
import { audit } from '../audit.js';

const PUBLIC_KEYS = [
  'station_name', 'tagline', 'description', 'contact_email', 'contact_phone',
  'address', 'facebook_url', 'youtube_url', 'x_url', 'instagram_url',
  'stream_public_url', 'advertising_email', 'advertising_info'
];

const MANAGER = ['super_admin', 'administrator', 'radio_manager'];

export function register(router) {
  router.get('/api/settings', async (ctx) => {
    const rows = await ctx.env.DB.prepare('SELECT key, value FROM station_settings').all();
    const map = {};
    for (const row of rows.results || []) map[row.key] = row.value;
    const pub = {};
    for (const k of PUBLIC_KEYS) if (map[k] !== undefined) pub[k] = map[k];
    return json({ settings: pub });
  }, { public: true });

  router.put('/api/settings', async (ctx) => {
    const entries = Object.entries(ctx.body || {});
    if (!entries.length) throw new HttpError(400, 'validation_error', 'No settings provided');
    for (const [key, value] of entries) {
      if (!/^[a-z0-9_]{2,64}$/.test(key)) throw new HttpError(400, 'validation_error', `Invalid setting key: ${key}`);
      if (typeof value !== 'string' || value.length > 2000) {
        throw new HttpError(400, 'validation_error', `Setting "${key}" must be a string of at most 2000 characters`);
      }
    }
    for (const [key, value] of entries) {
      await ctx.env.DB.prepare(
        `INSERT INTO station_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
      ).bind(key, value).run();
    }
    await audit(ctx.env, ctx.auth.user, 'settings_update', entries.map(([k]) => k).join(','), ctx.ip);
    const rows = await ctx.env.DB.prepare('SELECT key, value FROM station_settings').all();
    return json({ settings: Object.fromEntries((rows.results || []).map((r) => [r.key, r.value])) });
  }, { roles: MANAGER });

  router.post('/api/contact', async (ctx) => {
    await enforce(ctx.env, ctx.request, 'contact', 5, 60 * 60 * 1000);
    const name = str(ctx.body, 'name', { min: 2, max: 120 });
    const mail = str(ctx.body, 'email', { min: 5, max: 254 });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) throw new HttpError(400, 'validation_error', 'Field "email" must be a valid email address');
    const subject = str(ctx.body, 'subject', { min: 2, max: 200 });
    const message = str(ctx.body, 'message', { min: 10, max: 5000 });
    const r = await ctx.env.DB.prepare(
      'INSERT INTO contact_messages (name, email, subject, message, ip) VALUES (?, ?, ?, ?, ?)'
    ).bind(name, mail.toLowerCase(), subject, message, ctx.ip || null).run();
    return json({ ok: true, id: Number(r.meta.last_row_id) }, 201);
  }, { public: true });

  router.get('/api/contact', async (ctx) => {
    const status = enumVal(ctx.query, 'status', ['new', 'read', 'archived'], { optional: true });
    const rows = status
      ? await ctx.env.DB.prepare('SELECT * FROM contact_messages WHERE status = ? ORDER BY id DESC LIMIT 200').bind(status).all()
      : await ctx.env.DB.prepare('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 200').all();
    const counts = await ctx.env.DB.prepare('SELECT status, COUNT(*) AS n FROM contact_messages GROUP BY status').all();
    return json({ messages: rows.results || [], counts: counts.results || [] });
  }, { roles: MANAGER });

  router.put('/api/contact/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const status = enumVal(ctx.body, 'status', ['new', 'read', 'archived']);
    const r = await ctx.env.DB.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').bind(status, id).run();
    if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Message not found');
    return json({ ok: true });
  }, { roles: MANAGER });

  router.delete('/api/contact/:id', async (ctx) => {
    const id = Number(ctx.params.id);
    const r = await ctx.env.DB.prepare('DELETE FROM contact_messages WHERE id = ?').bind(id).run();
    if (!r.meta.changes) throw new HttpError(404, 'not_found', 'Message not found');
    await audit(ctx.env, ctx.auth.user, 'contact_delete', `id=${id}`, ctx.ip);
    return json({ ok: true });
  }, { roles: ['super_admin', 'administrator'] });

  router.get('/api/content/:page', async (ctx) => {
    const page = ctx.params.page;
    if (!/^[a-z0-9-]{2,50}$/.test(page)) throw new HttpError(400, 'validation_error', 'Invalid page name');
    const rows = await ctx.env.DB.prepare('SELECT section, content, updated_at FROM site_content WHERE page = ?').bind(page).all();
    return json({ page, sections: Object.fromEntries((rows.results || []).map((r) => [r.section, r.content])) });
  }, { public: true });

  router.put('/api/content/:page', async (ctx) => {
    const page = ctx.params.page;
    if (!/^[a-z0-9-]{2,50}$/.test(page)) throw new HttpError(400, 'validation_error', 'Invalid page name');
    const entries = Object.entries(ctx.body || {});
    if (!entries.length) throw new HttpError(400, 'validation_error', 'No content sections provided');
    for (const [section, content] of entries) {
      if (!/^[a-z0-9_]{2,64}$/.test(section) || typeof content !== 'string' || content.length > 20000) {
        throw new HttpError(400, 'validation_error', `Invalid section "${section}"`);
      }
    }
    for (const [section, content] of entries) {
      await ctx.env.DB.prepare(
        `INSERT INTO site_content (page, section, content, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(page, section) DO UPDATE SET content = excluded.content, updated_by = excluded.updated_by, updated_at = datetime('now')`
      ).bind(page, section, content, ctx.auth.user.id).run();
    }
    await audit(ctx.env, ctx.auth.user, 'content_update', page, ctx.ip);
    return json({ ok: true, page, sections: Object.fromEntries(entries) });
  }, { roles: MANAGER });
}
