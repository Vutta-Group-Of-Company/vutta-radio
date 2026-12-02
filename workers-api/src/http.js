export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }
  });
}

export function errorJson(status, code, message, details) {
  return json({ error: code, message, ...(details ? { details } : {}) }, status);
}

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function parseCookies(request) {
  const header = request.headers.get('Cookie') || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    let v = part.slice(idx + 1).trim();
    try { v = decodeURIComponent(v); } catch { /* keep raw */ }
    if (k) out[k] = v;
  }
  return out;
}

export function sessionCookie(env, value, maxAgeSeconds) {
  const secure = String(env.COOKIE_SECURE ?? 'true') === 'true' ? '; Secure' : '';
  const attrs = `Path=/; HttpOnly; SameSite=None${secure}` +
    (maxAgeSeconds !== undefined ? `; Max-Age=${maxAgeSeconds}` : '');
  return `vutta_session=${encodeURIComponent(value)}; ${attrs}`;
}

export function clientIp(request) {
  return request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || '';
}
