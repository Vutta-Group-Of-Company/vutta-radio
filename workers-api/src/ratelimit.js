export async function hit(env, key, limit, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const db = env.DB;
  await db.prepare('DELETE FROM rate_limit_hits WHERE key = ? AND ts < ?').bind(key, cutoff).run();
  await db.prepare('INSERT INTO rate_limit_hits (key, ts) VALUES (?, ?)').bind(key, now).run();
  const row = await db.prepare('SELECT COUNT(*) AS n FROM rate_limit_hits WHERE key = ? AND ts >= ?')
    .bind(key, cutoff).first();
  const count = Number(row.n);
  return { allowed: count <= limit, count, remaining: Math.max(0, limit - count) };
}

export async function enforce(env, request, bucket, limit, windowMs) {
  if (String(env.RATE_LIMIT_DISABLED || '') === 'true') return;
  const ip = request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'unknown';
  const { allowed } = await hit(env, `${bucket}:${ip}`, limit, windowMs);
  if (!allowed) {
    const err = new Error('Too many requests');
    err.status = 429; err.code = 'rate_limited';
    err.retryAfter = Math.ceil(windowMs / 1000);
    throw err;
  }
}
