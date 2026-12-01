'use strict';

/*
 * VUTTA RADIO HTML5 live player.
 * Connects to the real Icecast stream URL reported by the backend.
 * When the stream server is unreachable it shows an honest OFFLINE state
 * and retries with exponential backoff. It never fakes playback.
 */
(function () {
  const audio = new Audio();
  audio.preload = 'none';
  audio.crossOrigin = 'anonymous';

  const el = {
    playBtn: document.getElementById('playBtn'),
    badge: document.getElementById('liveBadge'),
    status: document.getElementById('npStatus'),
    title: document.getElementById('npTitle'),
    artist: document.getElementById('npArtist'),
    programme: document.getElementById('npProgramme'),
    artwork: document.getElementById('npArtwork'),
    volume: document.getElementById('volumeSlider'),
    mute: document.getElementById('muteBtn'),
    conn: document.getElementById('connStatus'),
    spinner: document.getElementById('bufferSpinner'),
    listeners: document.getElementById('npListeners')
  };
  if (!el.playBtn) return;

  const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

  let streamUrl = null;
  let wantPlay = false;
  let retry = 0;
  let retryTimer = null;
  let metaTimer = null;
  let lastOnline = null;

  const RETRY_STEPS = [1000, 2000, 4000, 8000, 15000, 30000];

  /*
   * Listener analytics ping. Real event, sent to the backend listener-events
   * API. Fire-and-forget: analytics must never affect playback.
   */
  let pingedConnect = false;
  function ping(event) {
    try {
      fetch(`${API_BASE}/listeners`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: event === 'disconnect',
        body: JSON.stringify({ mount: window.VUTTA_STREAM_MOUNT || '/autodj', event })
      }).catch(() => {});
    } catch (_) { /* ignore */ }
  }

  function setConn(msg, cls) {
    if (!el.conn) return;
    el.conn.className = 'conn-status' + (cls ? ' ' + cls : '');
    el.conn.textContent = msg;
  }

  function setBadge(online) {
    if (!el.badge) return;
    el.badge.classList.toggle('on', online);
    el.badge.querySelector('.badge-text').textContent = online ? 'Live Now' : 'Offline';
  }

  function setStatus(text, on) {
    if (!el.status) return;
    el.status.textContent = text;
    el.status.classList.toggle('on', !!on);
  }

  function setBusy(busy) {
    el.playBtn.disabled = busy;
    if (el.spinner) el.spinner.classList.toggle('active', busy);
  }

  function renderNowPlaying(np) {
    if (!np) return;
    if (el.title) el.title.textContent = np.online ? (np.title || 'VUTTA RADIO') : 'Station offline';
    if (el.artist) el.artist.textContent = np.online ? (np.artist || 'Live internet radio') : 'Stream server not reachable';
    if (el.listeners) el.listeners.textContent = np.online ? `${np.listeners} listening now` : '';
    if (el.programme) {
      el.programme.textContent = np.programme
        ? `Programme: ${np.programme.title}${np.programme.rj ? ' • RJ ' + np.programme.rj : ''}${np.programme.isLive ? ' (LIVE)' : ''}`
        : '';
    }
  }

  async function pollMetadata() {
    try {
      const np = await VuttaAPI.get('/now-playing');
      renderNowPlaying(np);
      setBadge(np.online);
      lastOnline = np.online;
      if (np.online) {
        retry = 0;
        if (wantPlay && audio.error) connectStream();
      }
      return np;
    } catch (_) {
      setBadge(false);
      return null;
    }
  }

  function connectStream() {
    if (!streamUrl) return;
    clearTimeout(retryTimer);
    setBusy(true);
    setStatus('Connecting…', false);
    audio.src = streamUrl + (streamUrl.includes('?') ? '&' : '?') + 'nocache=' + Date.now();
    audio.load();
    audio.play().then(() => {
      setBusy(false);
      wantPlay = true;
      retry = 0;
      setStatus(lastOnline === false ? 'Connecting (server offline)…' : 'On air', true);
      setConn('Connected to stream server');
    }).catch((err) => {
      setBusy(false);
      if (err && err.name === 'NotAllowedError') {
        wantPlay = false;
        el.playBtn.innerHTML = ICON_PLAY;
        setStatus('Tap play to start', false);
        setConn('Audio blocked by browser until you interact');
        return;
      }
      handleStreamError(err);
    });
  }

  function handleStreamError(err) {
    const offline = lastOnline === false;
    setBadge(offline ? false : false);
    setStatus('Offline', false);
    setConn(offline
      ? 'Stream server is offline. Retrying automatically…'
      : 'Stream error: ' + (err && err.message ? err.message : 'connection lost') + '. Retrying…', 'err');
    if (wantPlay) {
      const delay = RETRY_STEPS[Math.min(retry, RETRY_STEPS.length - 1)];
      retry += 1;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(connectStream, delay);
    }
  }

  audio.addEventListener('playing', () => {
    setBusy(false);
    setStatus('On air', true);
    setConn('Connected to stream server');
    if (!pingedConnect) { pingedConnect = true; ping('connect'); }
  });
  audio.addEventListener('waiting', () => setBusy(true));
  audio.addEventListener('playing', () => setBusy(false));
  audio.addEventListener('stalled', () => setBusy(true));
  audio.addEventListener('error', () => { if (audio.src) handleStreamError(new Error('Stream unavailable')); });
  audio.addEventListener('ended', () => { if (wantPlay) handleStreamError(new Error('Stream ended')); });

  el.playBtn.addEventListener('click', async () => {
    if (!streamUrl) {
      try {
        const np = await pollMetadata();
        streamUrl = np && np.streamUrl;
      } catch (_) { /* handled below */ }
      if (!streamUrl) {
        setConn('Cannot reach the station API. Check your connection.', 'err');
        return;
      }
    }
    wantPlay = !wantPlay;
    if (wantPlay) {
      el.playBtn.innerHTML = ICON_PAUSE;
      connectStream();
    } else {
      clearTimeout(retryTimer);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      el.playBtn.innerHTML = ICON_PLAY;
      setStatus('Paused', false);
      setConn('Playback paused');
      setBusy(false);
      if (pingedConnect) { pingedConnect = false; ping('disconnect'); }
    }
  });

  if (el.volume) {
    el.volume.addEventListener('input', () => {
      audio.volume = parseInt(el.volume.value, 10) / 100;
      audio.muted = false;
      if (el.mute) el.mute.textContent = audio.volume === 0 ? '🔇' : '🔊';
    });
    el.volume.value = '80';
    audio.volume = 0.8;
  }
  if (el.mute) {
    el.mute.addEventListener('click', () => {
      audio.muted = !audio.muted;
      el.mute.textContent = audio.muted || audio.volume === 0 ? '🔇' : '🔊';
    });
  }

  streamUrl = window.VUTTA_STREAM_URL || null;
  pollMetadata();
  metaTimer = setInterval(pollMetadata, 20000);
  window.addEventListener('beforeunload', () => {
    clearInterval(metaTimer);
    clearTimeout(retryTimer);
    if (pingedConnect) ping('disconnect');
  });
})();
