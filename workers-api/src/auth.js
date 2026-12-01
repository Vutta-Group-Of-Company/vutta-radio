const PBKDF2_ITERATIONS = 100000;
const enc = new TextEncoder();

async function deriveBits(password, saltBuffer) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBuffer, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await deriveBits(password, salt);
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password, stored) {
  try {
    const [scheme, iterStr, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'pbkdf2_sha256') return false;
    const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
    const expected = Uint8Array.from(atob(hashB64), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: Number(iterStr) }, key, expected.length * 8
    ));
    if (bits.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

function randomToken(bytes) {
  const buf = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

function sqlNow(offsetMs = 0) {
  return new Date(Date.now() + offsetMs).toISOString().slice(0, 19).replace('T', ' ');
}

export async function createSession(env, userId, ip, userAgent) {
  const id = randomToken(32);
  const csrf = randomToken(32);
  const ttlHours = Number(env.SESSION_TTL_HOURS || 12);
  await env.DB.prepare(
    'INSERT INTO sessions (id, user_id, csrf_token, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)'
  ).bind(id, userId, csrf, sqlNow(ttlHours * 3600 * 1000), ip || null, userAgent ? String(userAgent).slice(0, 255) : null).run();
  return { id, csrf, ttlHours };
}

export async function destroySession(env, sessionId) {
  if (!sessionId) return;
  await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
}

export async function getSessionUser(env, request) {
  const cookie = (request.headers.get('Cookie') || '');
  const m = cookie.match(/(?:^|;\s*)vutta_session=([^;]+)/);
  if (!m) return null;
  let sessionId;
  try { sessionId = decodeURIComponent(m[1]); } catch { return null; }
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.csrf_token, s.expires_at, u.id, u.username, u.email, u.role, u.display_name, u.is_active
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > datetime('now')`
  ).bind(sessionId).first();
  if (!row || !row.is_active) return null;
  return { sessionId: row.session_id, csrfToken: row.csrf_token, user: {
    id: row.id, username: row.username, email: row.email, role: row.role, display_name: row.display_name
  } };
}

export function hasRole(user, roles) {
  return !!user && roles.includes(user.role);
}
