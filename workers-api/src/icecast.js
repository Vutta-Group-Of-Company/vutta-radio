export async function fetchIcecastStatus(env) {
  const url = env.STREAM_STATUS_URL;
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000), headers: { 'Accept': 'application/json' } });
    if (!res.ok) return null;
    const data = await res.json();
    return normalize(data);
  } catch {
    return null;
  }
}

function normalize(data) {
  const stats = data && data.icestats;
  if (!stats) return null;
  let sources = stats.source;
  if (!sources) sources = [];
  else if (!Array.isArray(sources)) sources = [sources];
  return {
    server: { host: stats.host || null, location: stats.location || null, admin: stats.admin || null },
    sources: sources.map((s) => ({
      mount: s['server_name'] || s.mount || '',
      path: s.listenurl || null,
      title: s.title || s.yp_currently_playing || null,
      bitrate: s.bitrate ?? null,
      format: s['server_type'] || null,
      listeners: Number(s.listeners ?? 0),
      peak_listeners: Number(s['listener_peak'] ?? 0)
    }))
  };
}

export function totalListeners(status) {
  if (!status) return 0;
  return status.sources.reduce((sum, s) => sum + (Number(s.listeners) || 0), 0);
}

export function nowPlayingFromStatus(status, preferredMount) {
  if (!status) return null;
  const wanted = preferredMount || '/autodj';
  const src =
    status.sources.find((s) => (s.path || '').endsWith(wanted)) ||
    status.sources.find((s) => (s.path || '').endsWith('/live')) ||
    status.sources[0] ||
    null;
  if (!src) return null;
  let title = src.title || '';
  let artist = null;
  const idx = title.indexOf(' - ');
  if (idx > 0) { artist = title.slice(0, idx).trim(); title = title.slice(idx + 3).trim(); }
  return { raw_title: src.title || null, title: title || null, artist, mount: src.path, listeners: src.listeners, format: src.format, bitrate: src.bitrate };
}
