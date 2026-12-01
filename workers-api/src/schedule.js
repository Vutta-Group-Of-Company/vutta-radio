// Programme now/next resolution in IST (UTC+05:30), matching VUTTA Radio's audience.
const IST_OFFSET_MIN = 330;
const DAY = 1440;
const WEEK = 7 * DAY;

function nowIst() {
  const t = new Date(Date.now() + IST_OFFSET_MIN * 60000);
  const day = t.getUTCDay();
  const minutes = t.getUTCHours() * 60 + t.getUTCMinutes();
  return { day, minutes, abs: day * DAY + minutes };
}

function toMin(hhmm) {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
}

function covers(slot, minutes) {
  const s = toMin(slot.start_time);
  const e = toMin(slot.end_time);
  if (s === e) return false;
  if (s < e) return minutes >= s && minutes < e;
  return minutes >= s || minutes < e; // overnight slot
}

export async function nowNext(env) {
  const slots = await env.DB.prepare(
    `SELECT ss.id, ss.day_of_week, ss.start_time, ss.end_time, ss.is_live,
            p.id AS programme_id, p.title, p.slug, p.description, p.language, p.artwork,
            pr.name AS rj_name
     FROM schedule_slots ss
     JOIN programmes p ON p.id = ss.programme_id AND p.is_active = 1
     LEFT JOIN presenters pr ON pr.user_id = ss.live_rj_id
     ORDER BY ss.day_of_week, ss.start_time`
  ).all();
  const rows = slots.results || [];
  if (rows.length === 0) return { current: null, next: null };

  const { day, minutes, abs } = nowIst();
  const shape = (r) => ({
    slot_id: r.id,
    title: r.title,
    slug: r.slug,
    description: r.description,
    language: r.language,
    artwork: r.artwork,
    is_live: !!r.is_live,
    rj_name: r.rj_name || null,
    day_of_week: r.day_of_week,
    start_time: r.start_time,
    end_time: r.end_time
  });

  const todayRows = rows.filter((r) => r.day_of_week === day);
  const currentRow = todayRows.find((r) => covers(r, minutes)) || null;

  let nextRow = null;
  let bestDiff = Infinity;
  for (const r of rows) {
    const startAbs = r.day_of_week * DAY + toMin(r.start_time);
    let diff = (startAbs - abs + WEEK) % WEEK;
    if (diff === 0) diff = WEEK;
    if (currentRow && r.id === currentRow.id) continue;
    if (diff < bestDiff) { bestDiff = diff; nextRow = r; }
  }

  return {
    current: currentRow ? shape(currentRow) : null,
    next: nextRow ? { ...shape(nextRow), starts_in_minutes: bestDiff } : null
  };
}
