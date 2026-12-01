# VUTTA RADIO — Deployment Guide

## 0. Topology

| Piece | Runs on | Cost |
|---|---|---|
| Static website + PWA (`web/`) | Cloudflare Pages (free) | 0 |
| REST API (`server/`) | Same always-on Linux host as streaming | host cost only |
| Icecast + Liquidsoap (`streaming/`) | Same always-on Linux host (Docker) | host cost only |

**Honest constraint:** static/edge hosting (Cloudflare Pages/Workers) cannot
run Icecast or Liquidsoap — they are long-running processes with sockets.
Continuous 24/7 broadcasting therefore requires a small always-on Linux host
(any provider/VPS/bare-metal you control). Nothing in this project requires a
paid SaaS.

## 1. Always-on host: API + streaming

```bash
# 1. get the project onto the host
git clone <your repo> /srv/vutta-radio && cd /srv/vutta-radio

# 2. backend
cd server && npm install --omit=dev
cp ../.env.example ../.env && $EDITOR ../.env
npm run seed
# run under systemd (unit below) or: nohup npm start &

# 3. streaming
cd ../streaming
cp .env.example .env && $EDITOR .env
docker compose up -d --build
docker compose ps      # both healthy
```

### systemd unit (`/etc/systemd/system/vutta-radio.service`)

```ini
[Unit]
Description=VUTTA RADIO API
After=network.target

[Service]
WorkingDirectory=/srv/vutta-radio/server
EnvironmentFile=/srv/vutta-radio/.env
ExecStart=/usr/bin/node src/index.js
Restart=always
User=www-data

[Install]
WantedBy=multi-user.target
```

### Reverse proxy (recommended)

Terminate TLS (e.g. Caddy/nginx) in front of:
- `https://radio.example/` → API (`:3000`) which also serves `web/` (single-origin,
  simplest); **or**
- static site on Cloudflare Pages + `/api/*` proxied to the API host.

Example Caddy:
```
radio.example {
    reverse_proxy /api/* 127.0.0.1:3000
    reverse_proxy 127.0.0.1:3000
}
```

Open firewall ports: 80/443 (site+API), 8000 (Icecast for listeners), 8005
(Live harbor, only if RJs broadcast over the internet rather than a VPN).
**Do not** expose Liquidsoap telnet (1234) — it stays bound to 127.0.0.1 in
docker-compose.

## 2. Cloudflare Pages: website

1. Pages → Create project → connect Git repo (or direct upload).
2. Build command: *(none)* — Output directory: `web`.
3. `web/_headers` is applied automatically (CSP + security headers).
4. The player/stream URL comes from the API (`/api/now-playing`), so pages
   must be able to call `/api`. Single-origin behind the proxy above, or set
   `window.API_BASE` in `web/assets/js/api.js` and add a Pages redirect/proxy
   rule for `/api/*`.
5. Custom domain: Pages → Custom domains (free, automatic TLS).

## 3. Environment variables (checklist)

Backend `.env`: NODE_ENV=production, PUBLIC_URL, ICECAST_HOST/PORT (internal),
ICECAST_PUBLIC_* (listener-facing), MUSIC_DIR/PLAYLIST_DIR (absolute paths
matching streaming/.env), BACKUP_DIR, optional SESSION_SECRET.

`streaming/.env`: ICECAST_SOURCE_PASSWORD, ICECAST_RELAY_PASSWORD,
ICECAST_ADMIN_PASSWORD, LIVE_BROADCAST_PASSWORD, ICECAST_HOSTNAME,
MUSIC_DIR, PLAYLIST_DIR, LIQUIDSOAP_MODE.

Generate passwords: `openssl rand -hex 24`.

## 4. Post-deployment verification

```bash
curl -s https://radio.example/api/health
curl -s https://radio.example/api/now-playing
curl -s -o /dev/null -w '%{http_code}\n' https://radio.example/
curl -s http://STREAM_HOST:8000/status-json.xsl | head -c 300
# Lighthouse: installability + performance check of the PWA
```

Connect one encoder (see rj-manual.md) and confirm:
1. `/api/now-playing` flips `isLive:true`,
2. AutoDJ audio continues when the encoder disconnects,
3. dashboard AutoDJ "Skip" advances the track.

## 5. Updates

```bash
cd /srv/vutta-radio && git pull
cd server && npm install --omit=dev && npm test && systemctl restart vutta-radio
cd ../streaming && docker compose up -d --build
```
Migrations apply automatically on boot; SQLite WAL keeps the API hot-reload
safe during deploys.
