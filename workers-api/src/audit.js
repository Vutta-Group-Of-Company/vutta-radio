export async function audit(env, user, action, detail, ip) {
  await env.DB.prepare(
    'INSERT INTO audit_logs (user_id, username, action, detail, ip) VALUES (?, ?, ?, ?, ?)'
  ).bind(user?.id ?? null, user?.username ?? null, action, detail ? String(detail).slice(0, 2000) : null, ip || null).run();
}

export async function logSystem(env, level, source, message) {
  await env.DB.prepare('INSERT INTO system_logs (level, source, message) VALUES (?, ?, ?)')
    .bind(level, source, String(message).slice(0, 2000)).run();
}
