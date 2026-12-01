'use strict';

/*
 * VUTTA RADIO service worker.
 * - App shell (pages, css, js, icons) cached with a network-first + cache fallback.
 * - API responses are NEVER cached (live data must always be fresh).
 * - The audio stream is NEVER cached and must never be served from cache.
 * - Administration pages are explicitly excluded from caching.
 */
const CACHE = 'vutta-radio-shell-v2';
const OFFLINE_URL = 'offline.html';
const SHELL = [
  'index.html',
  'live.html',
  'about.html',
  'programmes.html',
  'schedule.html',
  'presenters.html',
  'podcasts.html',
  'advertise.html',
  'contact.html',
  'privacy.html',
  'terms.html',
  'offline.html',
  'assets/css/style.css',
  'assets/js/api.js',
  'assets/js/main.js',
  'assets/js/player.js',
  'assets/js/i18n.js',
  'assets/lang/en.json',
  'assets/lang/hi.json',
  'assets/lang/bn.json',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (url.pathname.startsWith('/admin')) return;

  if (url.pathname.startsWith('/api')) return;

  if (url.pathname.startsWith('/stream') || /\.(mp3|m3u8|aac|ogg|opus)(\?|$)/.test(url.pathname)) {
    return;
  }

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match(OFFLINE_URL)))
    );
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((hit) => {
        const network = fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(() => hit);
        return hit || network;
      })
    );
  }
});
