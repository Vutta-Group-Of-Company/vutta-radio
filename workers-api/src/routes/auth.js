import { json, sessionCookie, HttpError } from '../http.js';
import { str, email } from '../validate.js';
import { hashPassword, verifyPassword, createSession, destroySession, getSessionUser } from '../auth.js';
import { enforce } from '../ratelimit.js';
import { audit } from '../audit.js';

export function register(router) {
  router.post('/api/auth/login', async (ctx) => {
    const { env, request } = ctx;
    await enforce(env, request, 'login', 10, 15 * 60 * 1000);
    const username = str(ctx.body, 'username', { max: 100 });
    const password = str(ctx.body, 'password', { min: 8, max: 200 });
    const user = await env.DB.prepare('SELECT * FROM users WHERE username = ? OR email = ?')
      .bind(username, username).first();
    const ok = user && user.is_active && await verifyPassword(password, user.password_hash);
    if (!ok) return json({ error: 'invalid_credentials', message: 'Invalid username or password' }, 401);
    const sess = await createSession(env, user.id, ctx.ip, request.headers.get('User-Agent'));
    await audit(env, user, 'login', `role=${user.role}`, ctx.ip);
    const safe = { id: user.id, username: user.username, email: user.email, role: user.role, display_name: user.display_name };
    const res = json({ user: safe, csrf_token: sess.csrf }, 200);
    res.headers.append('Set-Cookie', sessionCookie(env, sess.id, sess.ttlHours * 3600));
    return res;
  }, { public: true });

  router.post('/api/auth/logout', async (ctx) => {
    const { env } = ctx;
    const auth = ctx.auth || await getSessionSilent(env, ctx.request);
    if (auth) await destroySession(env, auth.sessionId);
    const res = json({ ok: true }, 200);
    res.headers.append('Set-Cookie', sessionCookie(env, '', 0));
    return res;
  }, { public: true });

  router.get('/api/auth/me', async (ctx) => {
    const auth = ctx.auth || await getSessionUser(ctx.env, ctx.request);
    if (!auth) return json({ user: null }, 200);
    return json({ user: auth.user, csrf_token: auth.csrfToken }, 200);
  }, { public: true });

  router.post('/api/auth/change-password', async (ctx) => {
    const { env } = ctx;
    const current = str(ctx.body, 'current_password', { min: 8, max: 200 });
    const next = str(ctx.body, 'new_password', { min: 8, max: 200 });
    if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) {
      throw new HttpError(400, 'weak_password', 'New password must contain letters and numbers');
    }
    const row = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(ctx.auth.user.id).first();
    if (!await verifyPassword(current, row.password_hash)) {
      return json({ error: 'invalid_credentials', message: 'Current password is incorrect' }, 401);
    }
    await env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(await hashPassword(next), ctx.auth.user.id).run();
    await audit(env, ctx.auth.user, 'password_change', null, ctx.ip);
    return json({ ok: true }, 200);
  });

  router.post('/api/auth/bootstrap', async (ctx) => {
    const { env, request } = ctx;
    await enforce(env, request, 'bootstrap', 5, 60 * 60 * 1000);
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
    if (Number(row.n) > 0) {
      return json({ error: 'already_initialized', message: 'An administrator already exists. Bootstrap is permanently disabled.' }, 403);
    }
    const username = str(ctx.body, 'username', { min: 3, max: 50 });
    if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
      throw new HttpError(400, 'validation_error', 'Username may only contain letters, numbers, dot, dash, underscore');
    }
    const mail = email(ctx.body);
    const password = str(ctx.body, 'password', { min: 12, max: 200 });
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new HttpError(400, 'weak_password', 'Password must contain letters and numbers');
    }
    const display = str(ctx.body, 'display_name', { max: 100, optional: true, fallback: username });
    const hash = await hashPassword(password);
    const r = await env.DB.prepare(
      'INSERT INTO users (username, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)'
    ).bind(username, mail, hash, 'super_admin', display).run();
    const user = { id: Number(r.meta.last_row_id), username, email: mail, role: 'super_admin', display_name: display };
    const sess = await createSession(env, user.id, ctx.ip, request.headers.get('User-Agent'));
    await audit(env, user, 'bootstrap_admin', 'initial super_admin created', ctx.ip);
    const res = json({ user, csrf_token: sess.csrf }, 201);
    res.headers.append('Set-Cookie', sessionCookie(env, sess.id, sess.ttlHours * 3600));
    return res;
  }, { public: true });
}

async function getSessionSilent(env, request) {
  try { return await getSessionUser(env, request); } catch { return null; }
}
