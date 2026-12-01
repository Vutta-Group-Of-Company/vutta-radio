-- VUTTA RADIO schema v2: podcasts and listener events

CREATE TABLE IF NOT EXISTS podcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  audio_url TEXT NOT NULL,
  duration_seconds INTEGER,
  episode_number INTEGER,
  language TEXT NOT NULL DEFAULT 'bn',
  published INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_podcasts_published ON podcasts(published);

CREATE TABLE IF NOT EXISTS listener_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mount TEXT NOT NULL DEFAULT '/autodj',
  event TEXT NOT NULL CHECK (event IN ('connect','disconnect')),
  listener_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_listener_events_time ON listener_events(created_at);
CREATE INDEX IF NOT EXISTS idx_listener_events_day ON listener_events(created_at, event);
