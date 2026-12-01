# VUTTA RADIO — RJ LIVE BROADCASTING MANUAL

Live RJs connect to the Icecast **`/live`** mount with any Icecast-compatible
encoder. Liquidsoap is configured with live-priority: when a source is
connected to the harbor, the broadcast switches from AutoDJ to live instantly;
when the RJ disconnects, AutoDJ resumes automatically. A second simultaneous
live source cannot steal the mount (single-source harbor + mount fallback
ordering).

## 1. Connection settings (same for all encoders)

| Setting | Value |
|---|---|
| Server type | Icecast 2 |
| Host | your streaming host (e.g. `stream.vuttaradio.in`) |
| Port | **8005** (Liquidsoap harbor input — not 8000) |
| Mount | **/live** |
| Username | `source` (Icecast convention) |
| Password | `LIVE_BROADCAST_PASSWORD` from `streaming/.env` (ask the admin — never commit it) |
| Format | MP3 or AAC(LC) |
| Bitrate | 128 kbps (64–192 kbps supported) |
| Sample rate | 44100 Hz |
| Channels | Stereo |
| Public | No (stream URL is published by the station, not the directory) |

The public audience URL is always **port 8000 `/live`** — listeners never use
8005.

## 2. BUTT (Windows/macOS/Linux — simplest)

1. Settings → Server: add server, type Icecast, enter host/port 8005,
   mount `/live`, user `source`, password.
2. Settings → Audio: codec MP3, 128 kbps, 44100 Hz, stereo.
3. Select input device (microphone or mixer), check the level meter peaks.
4. Press ▶ ON. "Streaming" appears when connected; AutoDJ dips instantly.
5. Stream metadata: Settings → Stream → "song" title as `Show name — RJ name`.
6. When done press ■ OFF. AutoDJ resumes within a second.

## 3. Mixxx (Windows/macOS/Linux — full DJ software)

1. Options → Preferences → Live Broadcasting → Server: Icecast 2, host,
   port 8005, mount `/live`, login `source`, password.
2. Encoding: MP3 or Ogg (MP3 recommended for widest support), 128 kbps.
3. Enable "Enable Live Broadcasting" (checkbox) or the ON AIR button.
4. Mixxx sends master-mix output; use the microphone button to talk over tracks.
5. Metadata: set artist/title in Track Properties before going live.

## 4. Behaviour you will notice

| Event | Result |
|---|---|
| RJ connects to :8005 `/live` | Audience (port 8000) switches to the live voice immediately |
| RJ disconnects | AutoDJ resumes automatically on the same public mount |
| Second RJ tries to connect | Rejected — cannot corrupt the broadcast |
| Encoder crash / network drop | Icecast drops the source → AutoDJ fallback takes over |

## 5. Rules and etiquette

- Schedule your slot as a `LIVE` programme in the admin dashboard so the
  website shows the right show.
- Connect 2–3 minutes before your slot; test levels with headphones.
- Never share the source password; it changes whenever an RJ leaves — the
  admin updates `LIVE_BROADCAST_PASSWORD` in `streaming/.env` and runs
  `docker compose up -d` to apply.
- Do not broadcast content you do not have rights to; the station is
  responsible for its output.

## 6. Troubleshooting

| Symptom | Fix |
|---|---|
| "Authentication failed" | Wrong `LIVE_BROADCAST_PASSWORD` or user != `source` |
| Connects, nobody hears you | You used port 8000 instead of **8005**, or wrong mount (must be `/live`) |
| Audio stuttering | Lower bitrate to 96–128 kbps; check upload bandwidth (128 kbps ≈ 16 kB/s up) |
| Metadata not updating | Some encoders only send metadata on track change; set it before going live |
| Nothing helps | Ask the admin to check `docker compose logs -f liquidsoap` on the streaming host |
