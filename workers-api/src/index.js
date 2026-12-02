import { Router } from './router.js';
import { json, errorJson, parseCookies, sessionCookie, clientIp, HttpError } from './http.js';
import { getSessionUser } from './auth.js';
import { register as registerAuth } from './routes/auth.js';
import { register as registerUsers } from './routes/users.js';
import { register as registerContent } from './routes/content.js';
import { register as registerMedia } from './routes/media.js';
import { register as registerSite } from './routes/site.js';
import { register as registerAdmin } from './routes/admin.js';

const router = new Router();
registerAuth(router);
registerUsers(router);
registerContent(router);
registerMedia(router);
registerSite(router);
registerAdmin(router);

router.get('/api/health', async (ctx) => {
  const t = await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  return json({ ok: true, service: 'vutta-radio-api', database: t ? 'ok' : 'empty', time: new Date().toISOString() });
}, { public: true });

router.get('*', async () => errorJson(404, 'not_found', 'Endpoint not found'), { public: true });

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-site'
};

function corsHeaders(env, request) {
  const allowed = String(env.ALLOWED_ORIGIN || '').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = request.headers.get('Origin');
  const headers = {};
  if (allowed.length && origin && (allowed.includes(origin) || allowed.includes('*'))) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
    headers['Access-Control-Allow-Credentials'] = 'true';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, X-CSRF-Token, X-Track-Title, X-Track-Artist, X-Track-Album, X-Track-Filename';
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

async function readJson(request) {
  const type = request.headers.get('Content-Type') || '';
  if (!type.includes('application/json')) return {};
  try { return await request.json(); } catch { throw new HttpError(400, 'bad_json', 'Request body is not valid JSON'); }
}

export async function handleApi(request, env) {
  try {
    return await dispatch(request, env);
  } catch (err) {
    const status = err.status || 500;
    if (status === 500) {
      try {
        await env.DB.prepare('INSERT INTO system_logs (level, source, message) VALUES (?, ?, ?)')
          .bind('error', 'api', `${request.method} ${new URL(request.url).pathname}: ${err.message}`).run();
      } catch { /* logging must never mask the response */ }
    }
    const headers = err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : {};
    return errorJson(status, err.code || 'internal_error',
      status === 500 ? 'Internal server error' : err.message, err.details);
  }
}

async function dispatch(request, env) {
  const url = new URL(request.url);
  const cors = corsHeaders(env, request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, ...SECURITY_HEADERS } });
  }

  const matched = router.match(request.method, url.pathname);
  if (!matched) return errorJson(404, 'not_found', 'Endpoint not found', { path: url.pathname });
  if (matched.methodMismatch) return errorJson(405, 'method_not_allowed', `Method ${request.method} not allowed for ${url.pathname}`);

  const ctx = {
    env,
    request,
    params: matched.params,
    query: Object.fromEntries(url.searchParams),
    ip: clientIp(request),
    body: null,
    auth: null
  };

  const opts = matched.opts || {};
  if (!opts.public) {
    ctx.auth = await getSessionUser(env, request);
    if (!ctx.auth) return errorJson(401, 'unauthorized', 'Authentication required');
    if (opts.roles && !opts.roles.includes(ctx.auth.user.role)) {
      return errorJson(403, 'forbidden', `Requires role: ${opts.roles.join(' or ')}`);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      const token = request.headers.get('X-CSRF-Token');
      if (!token || token !== ctx.auth.csrfToken) {
        return errorJson(403, 'csrf_failed', 'Valid X-CSRF-Token header required for this request');
      }
    }
  }

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    ctx.body = await readJson(request);
  }

  const res = await matched.handler(ctx);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
  return res;
}

export function setCookieHeader(response, env, value, maxAgeSeconds) {
  response.headers.append('Set-Cookie', sessionCookie(env, value, maxAgeSeconds));
  return response;
}

export default {
  async fetch(request, env) {
    return handleApi(request, env);
  }
};
