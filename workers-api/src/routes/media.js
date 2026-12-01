import { json, HttpError } from '../http.js';
import { str, enumVal } from '../validate.js';
import { fetchIcecastStatus, totalListeners, nowPlayingFromStatus } from '../icecast.js';
import { nowNext } from '../schedule.js';
import { enforce } from '../ratelimit.js';

export function register(router) {
  router.get('/api/now-playing', async (ctx) => {
    const [status, sched] = await Promise.all([
      fetchIcecastStatus(ctx.env),
      nowNext(ctx.env)
    ]);
    const np = nowPlayingFromStatus(status, ctx.env.STREAM_MOUNT);
    const live = !!(np && (np.listeners > 0 || (np.raw_title && np.raw_title !== 'Unknown')));
    return json({
      live,
      server_configured: !!ctx.env.STREAM_STATUS_URL,
      now_playing: np ? { title: np.title, artist: np.artist, mount: np.mount, format: np.format, bitrate: np.bitrate } : null,
      listeners: totalListeners(status),
      programme: sched.current,
      next_programme: sched.next,
      stream_url: ctx.env.STREAM_PUBLIC_URL || null,
      retrieved_at: new Date().toISOString()
    }, 200, { 'Cache-Control': 'no-store' });
  }, { public: true });

  router.get('/api/stream/status', async (ctx) => {
    const status = await fetchIcecastStatus(ctx.env);
    if (!status) {
      return json({
        live: false,
        server_configured: !!ctx.env.STREAM_STATUS_URL,
        message: ctx.env.STREAM_STATUS_URL
          ? 'Streaming server is unreachable or returned an error.'
          : 'Streaming server is not configured for this deployment (STREAM_STATUS_URL is unset).',
        listeners: 0,
        mounts: [],
        checked_at: new Date().toISOString()
      }, 200, { 'Cache-Control': 'no-store' });
    }
    return json({
      live: status.sources.length > 0,
      server: status.server,
      listeners: totalListeners(status),
      mounts: status.sources,
      checked_at: new Date().toISOString()
    }, 200, { 'Cache-Control': 'no-store' });
  }, { public: true });

  router.post('/api/listeners', async (ctx) => {
    await enforce(ctx.env, ctx.request, 'listener_ping', 120, 60 * 60 * 1000);
    const event = enumVal(ctx.body, 'event', ['connect', 'disconnect'], { optional: true, fallback: 'connect' });
    const key = str(ctx.body, 'session_key', { min: 8, max: 64, optional: true, fallback: null }) ||
      `ip:${ctx.ip || 'anon'}`;
    const mount = str(ctx.body, 'mount', { max: 100, optional: true, fallback: '/autodj' });
    await ctx.env.DB.prepare('INSERT INTO listener_events (mount, event, listener_key) VALUES (?, ?, ?)')
      .bind(mount, event, key).run();
    return json({ ok: true }, 201);
  }, { public: true });

  router.get('/api/listeners', async (ctx) => {
    const db = ctx.env.DB;
    const day1 = await db.prepare(
      `SELECT COUNT(*) AS n FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-1 day')`
    ).first();
    const day7 = await db.prepare(
      `SELECT COUNT(*) AS n FROM listener_events WHERE event = 'connect' AND created_at >= datetime('now', '-7 day')`
    ).first();
    const byDay = await db.prepare(
      `SELECT date(created_at) AS day,
              SUM(CASE WHEN event = 'connect' THEN 1 ELSE 0 END) AS connects,
              SUM(CASE WHEN event = 'disconnect' THEN 1 ELSE 0 END) AS disconnects
       FROM listener_events WHERE created_at >= datetime('now', '-14 day')
       GROUP BY date(created_at) ORDER BY day`
    ).all();
    const status = await fetchIcecastStatus(ctx.env);
    return json({
      last_24h: Number(day1.n),
      last_7d: Number(day7.n),
      daily: byDay.results || [],
      current_live_listeners: totalListeners(status),
      generated_at: new Date().toISOString()
    }, 200, { 'Cache-Control': 'no-store' });
  }, { roles: ['super_admin', 'administrator', 'radio_manager'] });

  router.get('/api/broadcast/now-playing', async (ctx) => {
    const status = await fetchIcecastStatus(ctx.env);
    const np = nowPlayingFromStatus(status, ctx.env.STREAM_MOUNT);
    return json({ now_playing: np, listeners: totalListeners(status) }, 200, { 'Cache-Control': 'no-store' });
  }, { public: true });

  router.post('/api/broadcast/command', async (ctx) => {
    const command = enumVal(ctx.body, 'command', ['skip', 'reload_playlist', 'switch_to_live', 'switch_to_autodj']);
    throw new HttpError(501, 'not_available_on_workers',
      `Command "${command}" must be sent to the Liquidsoap telnet control port (loopback-only, port 1234) on the streaming server. ` +
      'Cloudflare Workers cannot reach it. From the streaming host run: echo "' + command + '" | nc 127.0.0.1 1234. ' +
      'See docs/rj-broadcasting-manual.md.');
  }, { roles: ['super_admin', 'administrator', 'radio_manager'] });
}
