import { json, HttpError } from '../http.js';
import { str, email, enumVal } from '../validate.js';
import { hashPassword } from '../auth.js';
import { audit } from '../audit.js';

const ROLES = ['super_admin', 'administrator', 'radio_manager', 'rj'];
const ADMIN_ROLES = ['super_admin', 'administrator'];

function publicUser(u) {
  return { id: u.id, username: u.username, email: u.email, role: u.role, display_name: u.display_name, is_active: !!u.is_active, created_at: u.created_at };
}

export function register(router) {
  router.get('/api/users', async (ctx) => {
    const rows = await ctx.env.DB.prepare('SELECT * FROM users ORDER BY id').all();
    return json({ users: (rows.results || []).map(publicUser) });
  }, { roles: ADMIN_ROLES });

  router.post('/api/users', async (ctx) => {
    const { env, body } = ctx;
    const username = str(body, 'username', { min: 3, max: 50 });
    if (!/^[a-zA-Z0-9_.-]+$/.test(username)) throw new HttpError(400, 'validation_error', 'Invalid username format');
    const mail = email(body);
    const role = enumVal(body, 'role', ROLES);
    if (role === 'super_admin' && ctx.auth.user.role !== 'super_admin') {
      throw new HttpError(403, 'forbidden', 'Only a super_admin can create super_admin accounts');
    }
    const password = str(body, 'password', { min: 12, max: 200 });
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new HttpError(400, 'weak_password', 'Password must contain letters and numbers');
    const display = str(body, 'display_name', { max: 100, optional: true, fallback: username });
    const dup = await env.DB.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE').bind(username, mail).first();
    if (dup) throw new HttpError(409, 'conflict', 'Username or email already exists');
    const r = await env.DB.prepare(
      'INSERT INTO users (username, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)'
    ).bind(username, mail, await hashPassword(password), role, display).run();
    await audit(env, ctx.auth.user, 'user_create', `${username}:${role}`, ctx.ip);
    return json({ user: { id: Number(r.meta.last_row_id), username, email: mail, role, display_name: display, is_active: true } }, 201);
  }, { roles: ADMIN_ROLES });

  router.put('/api/users/:id', async (ctx) => {
    const { env, body, params } = ctx;
    const id = Number(params.id);
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    if (!target) throw new HttpError(404, 'not_found', 'User not found');
    const updates = {};
    if (body.display_name !== undefined) updates.display_name = str(body, 'display_name', { max: 100 });
    if (body.email !== undefined) updates.email = email(body);
    if (body.is_active !== undefined) updates.is_active = body.is_active ? 1 : 0;
    if (body.role !== undefined) {
      const role = enumVal(body, 'role', ROLES);
      if (role === 'super_admin' && ctx.auth.user.role !== 'super_admin') {
        throw new HttpError(403, 'forbidden', 'Only a super_admin can grant super_admin role');
      }
      if (target.role === 'super_admin' && role !== 'super_admin') {
        const supers = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND is_active = 1").first();
        if (Number(supers.n) <= 1) throw new HttpError(409, 'conflict', 'Cannot demote the last active super_admin');
      }
      updates.role = role;
    }
    if (id === ctx.auth.user.id && updates.is_active === 0) {
      throw new HttpError(409, 'conflict', 'You cannot deactivate your own account');
    }
    const keys = Object.keys(updates);
    if (keys.length === 0) throw new HttpError(400, 'validation_error', 'No updatable fields provided');
    const setSql = keys.map((k) => `${k} = ?`).join(', ');
    await env.DB.prepare(`UPDATE users SET ${setSql}, updated_at = datetime('now') WHERE id = ?`)
      .bind(...keys.map((k) => updates[k]), id).run();
    await audit(env, ctx.auth.user, 'user_update', `id=${id} fields=${keys.join(',')}`, ctx.ip);
    const updated = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    return json({ user: publicUser(updated) });
  }, { roles: ADMIN_ROLES });

  router.delete('/api/users/:id', async (ctx) => {
    const { env, params } = ctx;
    const id = Number(params.id);
    if (id === ctx.auth.user.id) throw new HttpError(409, 'conflict', 'You cannot delete your own account');
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    if (!target) throw new HttpError(404, 'not_found', 'User not found');
    if (target.role === 'super_admin') {
      const supers = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND is_active = 1").first();
      if (Number(supers.n) <= 1) throw new HttpError(409, 'conflict', 'Cannot delete the last active super_admin');
    }
    await env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
    await audit(env, ctx.auth.user, 'user_delete', `${target.username}`, ctx.ip);
    return json({ ok: true });
  }, { roles: ADMIN_ROLES });

  router.post('/api/users/:id/reset-password', async (ctx) => {
    const { env, body, params } = ctx;
    const id = Number(params.id);
    const target = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    if (!target) throw new HttpError(404, 'not_found', 'User not found');
    const password = str(body, 'password', { min: 12, max: 200 });
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) throw new HttpError(400, 'weak_password', 'Password must contain letters and numbers');
    await env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(await hashPassword(password), id).run();
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id).run();
    await audit(env, ctx.auth.user, 'user_reset_password', `id=${id}`, ctx.ip);
    return json({ ok: true });
  }, { roles: ADMIN_ROLES });
}
