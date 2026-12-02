'use strict';

/* VUTTA RADIO Admin SPA. All actions call the real backend API with CSRF. */

const MODULES = [
  { id: 'dashboard', label: '📊 Dashboard', roles: ['super_admin', 'administrator', 'radio_manager', 'rj'], group: 'Overview' },
  { id: 'nowplaying', label: '📻 Now Playing', roles: ['super_admin', 'administrator', 'radio_manager', 'rj'], group: 'Overview' },
  { id: 'station', label: '🎵 Station settings', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Station' },
  { id: 'streaming', label: '🛰️ Streaming settings', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Station' },
  { id: 'tracks', label: '🎧 Audio library', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Music' },
  { id: 'playlists', label: '📜 Playlists', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Music' },
  { id: 'podcasts', label: '🎙️ Podcasts', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Music' },
  { id: 'autodj', label: '🤖 AutoDJ controls', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Music' },
  { id: 'programmes', label: '🎙️ Programmes', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Broadcast' },
  { id: 'schedule', label: '🗓️ Schedule', roles: ['super_admin', 'administrator', 'radio_manager', 'rj'], group: 'Broadcast' },
  { id: 'presenters', label: '🎤 Presenters / RJ', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Broadcast' },
  { id: 'stats', label: '📈 Listener statistics', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Insights' },
  { id: 'content', label: '📝 Website content', roles: ['super_admin', 'administrator', 'radio_manager'], group: 'Site' },
  { id: 'contact', label: '💬 Contact messages', roles: ['super_admin', 'administrator'], group: 'Site' },
  { id: 'users', label: '👥 User management', roles: ['super_admin', 'administrator'], group: 'System' },
  { id: 'logs', label: '🧾 System logs', roles: ['super_admin', 'administrator'], group: 'System' },
  { id: 'backups', label: '💾 Backup & restore', roles: ['super_admin', 'administrator'], group: 'System' }
];

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
let currentUser = null;
let currentModule = 'dashboard';

const $ = (sel, root = document) => root.querySelector(sel);
const main = () => $('#adminMain');
const esc = (s) => window.escapeHtml(s);

function msg(el, text, ok = false) {
  if (!el) return;
  el.className = 'form-msg ' + (ok ? 'ok' : 'err');
  el.textContent = text;
}

async function render() {
  if (!currentUser) return;
  const nav = $('#adminNav');
  const allowed = MODULES.filter((m) => m.roles.includes(currentUser.role));
  let lastGroup = '';
  nav.innerHTML = '<ul>' + allowed.map((m) => {
    const g = m.group !== lastGroup ? `<li class="group">${m.group}</li>` : '';
    lastGroup = m.group;
    return `${g}<li><button data-mod="${m.id}" class="${m.id === currentModule ? 'active' : ''}">${m.label}</button></li>`;
  }).join('') + '</ul>';
  nav.querySelectorAll('button[data-mod]').forEach((b) =>
    b.addEventListener('click', () => { currentModule = b.dataset.mod; render(); }));
  $('#adminView').style.display = 'grid';
  $('#loginView').style.display = 'none';
  $('#headerRight').style.display = 'flex';
  $('#userPill').textContent = `${currentUser.displayName} (${currentUser.role})`;
  main().innerHTML = '<p>Loading…</p>';
  try {
    await VIEWS[currentModule]();
  } catch (e) {
    main().innerHTML = `<div class="card"><p class="form-msg err">${esc(e.message)}</p></div>`;
  }
}

/* ---------------- Views ---------------- */

const VIEWS = {
  async dashboard() {
    const np = await VuttaAPI.get('/now-playing').catch(() => null);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const current = np && np.programme;
    const next = np && np.next_programme;
    const playing = np && np.now_playing;

    main().innerHTML = `
      <h1>Dashboard</h1>
      <div class="stat-cards">
        <div class="stat-card"><div class="num">${np && np.live ? 'ON AIR' : 'OFFLINE'}</div><div class="lbl">Stream status</div></div>
        <div class="stat-card"><div class="num">${np ? np.listeners : '—'}</div><div class="lbl">Listeners now</div></div>
        <div class="stat-card"><div class="num">${esc(playing && playing.title ? playing.title : '—')}</div><div class="lbl">Now playing</div></div>
        <div class="stat-card"><div class="num">${esc(current && current.title ? current.title : 'None')}</div><div class="lbl">Current programme</div></div>
      </div>
      <div class="section-block">
        <h2>Quick actions</h2>
        <div class="toolbar">
          <button class="btn small" data-go="tracks">Add music</button>
          <button class="btn small" data-go="schedule">Edit schedule</button>
          <button class="btn small" data-go="backups">Create backup</button>
          <button class="btn small secondary" id="refreshDash">Refresh</button>
        </div>
      </div>
      <div class="section-block"><h2>Up next</h2>
        <div class="card"><p>${next ? esc(next.title) + ' — ' + dayNames[next.day_of_week] + ' ' + next.start_time + ' IST' : 'Nothing scheduled.'}</p></div>
      </div>`;
    main().querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { currentModule = b.dataset.go; render(); }));
    $('#refreshDash').addEventListener('click', () => render());
  },

  async nowplaying() {
    const np = await VuttaAPI.get('/now-playing');
    const playing = np.now_playing;
    const programme = np.programme;

    main().innerHTML = `
      <h1>Now Playing</h1>
      <div class="stat-cards">
        <div class="stat-card"><div class="num">${np.live ? 'ON AIR' : 'OFFLINE'}</div><div class="lbl">Stream</div></div>
        <div class="stat-card"><div class="num">${programme && programme.is_live ? 'LIVE' : 'AutoDJ'}</div><div class="lbl">Source</div></div>
        <div class="stat-card"><div class="num">${np.listeners}</div><div class="lbl">Listeners</div></div>
      </div>
      <div class="card section-block">
        <h2>${esc(playing && playing.title ? playing.title : '—')}</h2>
        <p>${esc(playing && playing.artist ? playing.artist : '—')}</p>
        ${programme ? `<p class="meta">Programme: ${esc(programme.title)}${programme.rj_name ? ' • ' + esc(programme.rj_name) : ''}${programme.is_live ? ' (LIVE)' : ''}</p>` : ''}
        <p class="meta">Stream URL: <code>${esc(np.stream_url || '—')}</code></p>
      </div>
      <button class="btn small secondary" id="npRefresh">Refresh</button>`;
    $('#npRefresh').addEventListener('click', () => render());
  },

  async station() {
    const s = await VuttaAPI.get('/station');
    const F = [
      ['station_name', 'Station name'], ['tagline', 'Tagline'], ['description', 'Description'],
      ['stream_url', 'Public stream URL'], ['contact_email', 'Contact email'], ['contact_phone', 'Contact phone'],
      ['address', 'Address'], ['timezone', 'Timezone'], ['default_language', 'Default language'],
      ['social_facebook', 'Facebook URL'], ['social_instagram', 'Instagram URL'], ['social_youtube', 'YouTube URL'],
      ['social_x', 'X (Twitter) URL'], ['social_whatsapp', 'WhatsApp link']
    ];
    main().innerHTML = `
      <h1>Station settings</h1>
      <form class="card" id="stationForm">
        ${F.map(([k, label]) => `<div class="field"><label for="f_${k}">${label}</label>
          <input type="text" id="f_${k}" data-key="${k}" value="${esc(s[k] || '')}"></div>`).join('')}
        <button class="btn" type="submit">Save settings</button>
        <div class="form-msg" id="stationMsg"></div>
      </form>`;
    $('#stationForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const body = {};
      ev.target.querySelectorAll('input[data-key]').forEach((i) => { body[i.dataset.key] = i.value; });
      try {
        await VuttaAPI.put('/station', body);
        msg($('#stationMsg'), 'Settings saved.', true);
      } catch (e) { msg($('#stationMsg'), e.message); }
    });
  },

  async streaming() {
    const [station, cfg] = await Promise.all([VuttaAPI.get('/station'), VuttaAPI.get('/autodj/status').catch(() => null)]);
    main().innerHTML = `
      <h1>Streaming settings</h1>
      <div class="card section-block">
        <h2>Icecast endpoints</h2>
        <p><strong>Public stream (listeners):</strong> <code>${esc(station.stream_url)}</code></p>
        <p><strong>AutoDJ mount:</strong> <code>/autodj</code></p>
        <p><strong>Live RJ mount:</strong> <code>/live</code></p>
        <p class="meta">Source and admin passwords are configured only in the streaming server environment (see streaming/ directory). They are never stored or shown here.</p>
      </div>
      <div class="card section-block">
        <h2>Liquidsoap AutoDJ</h2>
        ${cfg ? `<p>Telnet control: <code>${esc(cfg.telnet.host)}:${cfg.telnet.port}</code></p>`
              : '<p class="form-msg err">AutoDJ control service is not reachable from the backend.</p>'}
        <p class="meta">AutoDJ runs as a separate Liquidsoap service. Use the AutoDJ controls module to skip/start/stop it when it is online.</p>
      </div>
      <div class="card section-block">
        <h2>Live RJ broadcasting</h2>
        <p>RJs connect their encoder (e.g. Butt, Mixxx, RadioDJ) to the Icecast <code>/live</code> mount using the source password from the server configuration. When a live source connects, listeners are moved from AutoDJ to live automatically; when it disconnects, AutoDJ resumes. Full instructions: <em>docs/rj-manual.md</em>.</p>
      </div>`;
  },

  async tracks() {
    const { tracks, total } = await VuttaAPI.get('/tracks?limit=200');
    main().innerHTML = `
      <h1>Audio library <span class="pill">${total} tracks</span></h1>
      <div class="card section-block">
        <h2>Upload audio</h2>
        <form id="uploadForm" class="inline-form">
          <div class="field"><label for="upTitle">Title</label><input type="text" id="upTitle" required maxlength="200"></div>
          <div class="field"><label for="upArtist">Artist</label><input type="text" id="upArtist" maxlength="200"></div>
          <div class="field"><label for="upAlbum">Album</label><input type="text" id="upAlbum" maxlength="200"></div>
          <div class="field"><label for="upFile">Audio file (mp3, wav, ogg, flac, aac)</label><input type="file" id="upFile" accept=".mp3,.wav,.ogg,.oga,.flac,.aac" required></div>
          <button class="btn" type="submit">Upload</button>
          <div class="form-msg" id="upMsg"></div>
        </form>
      </div>
      <table class="data-table"><thead><tr><th>Title</th><th>Artist</th><th>Album</th><th>Size</th><th>Added</th><th>Actions</th></tr></thead>
      <tbody>${tracks.map((t) => `<tr>
        <td>${esc(t.title)}</td><td>${esc(t.artist)}</td><td>${esc(t.album || '—')}</td>
        <td>${(t.sizeBytes / 1048576).toFixed(1)} MB</td><td>${esc(String(t.createdAt || '').slice(0, 10))}</td>
        <td><div class="row-actions"><button class="btn small danger" data-del="${t.id}" data-name="${esc(t.title)}">Delete</button></div></td>
      </tr>`).join('')}</tbody></table>
      ${tracks.length ? '' : '<p style="margin-top:0.8rem">No tracks yet. Upload audio files to build the AutoDJ rotation.</p>'}`;
    $('#uploadForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const file = $('#upFile').files[0];
      const m = $('#upMsg');
      msg(m, 'Uploading…');
      try {
        await VuttaAPI.uploadAudio({ title: $('#upTitle').value, artist: $('#upArtist').value, album: $('#upAlbum').value }, file);
        msg(m, 'Upload complete.', true);
        setTimeout(render, 600);
      } catch (e) { msg(m, e.fields ? Object.values(e.fields)[0] : e.message); }
    });
    main().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm(`Delete track "${b.dataset.name}"? This also removes it from playlists.`)) return;
      try { await VuttaAPI.del(`/tracks/${b.dataset.del}`); render(); } catch (e) { alert(e.message); }
    }));
  },

  async playlists() {
    const [{ playlists }, { tracks }] = await Promise.all([
      VuttaAPI.get('/playlists'), VuttaAPI.get('/tracks?limit=500')
    ]);
    main().innerHTML = `
      <h1>Playlist management</h1>
      <div class="card section-block">
        <h2>Create playlist</h2>
        <form id="plForm" class="inline-form">
          <div class="field"><label>Name</label><input type="text" id="plName" required maxlength="100"></div>
          <div class="field"><label>Playback</label>
            <select id="plMode"><option value="random">Random</option><option value="sequential">Sequential</option></select></div>
          <div class="field"><label>Crossfade (s)</label><input type="number" id="plCross" min="0" max="15" step="0.5" value="2"></div>
          <div class="field"><label>Fallback</label><select id="plFallback"><option value="no">No</option><option value="yes">Yes — AutoDJ fallback</option></select></div>
          <button class="btn" type="submit">Create</button>
          <div class="form-msg" id="plMsg"></div>
        </form>
      </div>
      ${playlists.map((p) => `
      <div class="card section-block" data-pl="${p.id}">
        <h2>${esc(p.name)} ${p.isFallback ? '<span class="pill ok">FALLBACK</span>' : ''} <span class="pill ${p.isActive ? 'ok' : 'off'}">${p.isActive ? 'active' : 'inactive'}</span></h2>
        <p class="meta">${p.mode} • crossfade ${p.crossfadeSeconds}s • ${p.tracks.length} tracks • file: <code>${esc(p.liquidsoapFile || '—')}</code></p>
        <table class="data-table"><thead><tr><th>#</th><th>Title</th><th>Artist</th><th></th></tr></thead><tbody>
          ${p.tracks.map((t) => `<tr><td>${t.position}</td><td>${esc(t.title)}</td><td>${esc(t.artist)}</td>
            <td><button class="btn small danger" data-rm="${t.id}" data-pl="${p.id}">Remove</button></td></tr>`).join('')}
        </tbody></table>
        <div class="toolbar" style="margin-top:0.7rem">
          <select data-addsel="${p.id}">${tracks.filter((t) => !p.tracks.some((pt) => pt.id === t.id))
            .map((t) => `<option value="${t.id}">${esc(t.title)} — ${esc(t.artist)}</option>`).join('')}</select>
          <button class="btn small" data-add="${p.id}">Add track</button>
          <button class="btn small secondary" data-skip="${p.id}">Skip current (AutoDJ)</button>
          <button class="btn small danger" data-delpl="${p.id}" ${p.isFallback ? 'disabled title="Promote another playlist first"' : ''}>Delete playlist</button>
        </div>
      </div>`).join('')}`;
    $('#plForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await VuttaAPI.post('/playlists', {
          name: $('#plName').value, mode: $('#plMode').value,
          crossfadeSeconds: parseFloat($('#plCross').value),
          isFallback: $('#plFallback').value === 'yes'
        });
        render();
      } catch (e) { msg($('#plMsg'), e.message); }
    });
    main().querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', async () => {
      const sel = main().querySelector(`[data-addsel="${b.dataset.add}"]`);
      if (!sel.value) return;
      try { await VuttaAPI.post(`/playlists/${b.dataset.add}/tracks`, { trackId: Number(sel.value) }); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.del(`/playlists/${b.dataset.pl}/tracks/${b.dataset.rm}`); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-skip]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.post('/autodj/skip', {}); alert('Skip command sent to Liquidsoap.'); }
      catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-delpl]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this playlist?')) return;
      try { await VuttaAPI.del(`/playlists/${b.dataset.delpl}`); render(); } catch (e) { alert(e.message); }
    }));
  },

  async autodj() {
    let status = null, err = null;
    try { status = await VuttaAPI.post('/autodj/command', { command: 'autodj.get_status' }); }
    catch (e) { err = e.message; }
    main().innerHTML = `
      <h1>AutoDJ controls</h1>
      <div class="card section-block">
        <h2>Status</h2>
        ${status ? `<pre class="log-line">${esc(status.output || '(no output)')}</pre><p class="meta">Connected to Liquidsoap telnet.</p>`
                 : `<p class="form-msg err">${esc(err || 'Unknown error')}</p>
                    <p class="meta">AutoDJ runs on the streaming host (docker compose). These controls use the Liquidsoap telnet interface and work when that service is running.</p>`}
      </div>
      <div class="toolbar">
        <button class="btn" data-cmd="autodj.skip">Skip track</button>
        <button class="btn secondary" data-cmd="autodj.start">Start</button>
        <button class="btn secondary" data-cmd="autodj.stop">Stop</button>
        <button class="btn secondary" data-cmd="uptime">Uptime</button>
        <button class="btn secondary" id="djRefresh">Refresh</button>
      </div>
      <div class="form-msg" id="djMsg"></div>`;
    main().querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', async () => {
      const m = $('#djMsg');
      msg(m, 'Sending…');
      try {
        const r = await VuttaAPI.post('/autodj/command', { command: b.dataset.cmd });
        msg(m, 'Response: ' + (r.output || '(ok)'), true);
      } catch (e) { msg(m, e.message); }
    }));
    $('#djRefresh').addEventListener('click', () => render());
  },

  async podcasts() {
    const { podcasts } = await VuttaAPI.get('/podcasts?all=true&limit=100');
    main().innerHTML = `
      <h1>Podcast management</h1>
      <div class="card section-block">
        <h2>Add episode</h2>
        <form id="podForm" class="inline-form">
          <div class="field"><label>Title</label><input type="text" id="podTitle" required maxlength="160"></div>
          <div class="field" style="flex:2"><label>Audio URL (https://…)</label><input type="url" id="podUrl" required maxlength="500" placeholder="https://cdn.example.test/ep1.mp3"></div>
          <div class="field"><label>Language</label>
            <select id="podLang"><option value="bn">Bengali</option><option value="hi">Hindi</option><option value="en">English</option></select>
          </div>
          <div class="field"><label>Episode #</label><input type="number" id="podEp" min="1" max="100000"></div>
          <div class="field" style="flex:2"><label>Description</label><input type="text" id="podDesc" maxlength="4000"></div>
          <label class="field"><input type="checkbox" id="podPub" checked> Publish now</label>
          <button class="btn" type="submit">Add</button>
          <div class="form-msg" id="podMsg"></div>
        </form>
        <p class="muted">Audio files stay on your CDN/hosting; store the public URL here. Unpublished episodes are hidden from the public site.</p>
      </div>
      <table class="data-table"><thead><tr><th>Title</th><th>Language</th><th>Episode</th><th>Status</th><th></th></tr></thead>
      <tbody>${podcasts.map((p) => `<tr>
        <td>${esc(p.title)}</td><td>${esc(p.language || '')}</td><td>${p.episodeNumber || '—'}</td>
        <td><span class="pill ${p.published ? 'ok' : 'off'}">${p.published ? 'published' : 'draft'}</span></td>
        <td><div class="row-actions">
          <button class="btn small secondary" data-pub="${p.id}" data-published="${p.published}">${p.published ? 'Unpublish' : 'Publish'}</button>
          <button class="btn small danger" data-del="${p.id}">Delete</button></div></td>
      </tr>`).join('')}</tbody></table>`;
    $('#podForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await VuttaAPI.post('/podcasts', {
          title: $('#podTitle').value,
          audioUrl: $('#podUrl').value,
          language: $('#podLang').value,
          episodeNumber: $('#podEp').value ? Number($('#podEp').value) : undefined,
          description: $('#podDesc').value,
          published: $('#podPub').checked
        });
        render();
      } catch (e) { msg($('#podMsg'), e.message); }
    });
    main().querySelectorAll('[data-pub]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.patch(`/podcasts/${b.dataset.pub}`, { published: b.dataset.published !== 'true' }); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this podcast episode?')) return;
      try { await VuttaAPI.del(`/podcasts/${b.dataset.del}`); render(); } catch (e) { alert(e.message); }
    }));
  },

  async programmes() {
    const { programmes } = await VuttaAPI.get('/programmes?all=true');
    main().innerHTML = `
      <h1>Programme management</h1>
      <div class="card section-block">
        <h2>Create programme</h2>
        <form id="prForm" class="inline-form">
          <div class="field"><label>Title</label><input type="text" id="prTitle" required maxlength="150"></div>
          <div class="field"><label>Language</label>
            <select id="prLang"><option>Bengali</option><option>Hindi</option><option>English</option></select></div>
          <div class="field" style="flex:2"><label>Description</label><input type="text" id="prDesc" maxlength="500"></div>
          <button class="btn" type="submit">Create</button>
          <div class="form-msg" id="prMsg"></div>
        </form>
      </div>
      <table class="data-table"><thead><tr><th>Title</th><th>Language</th><th>Host</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${programmes.map((p) => `<tr>
        <td>${esc(p.title)}</td><td>${esc(p.language)}</td><td>${esc(p.hostName || '—')}</td>
        <td><span class="pill ${p.isActive ? 'ok' : 'off'}">${p.isActive ? 'active' : 'inactive'}</span></td>
        <td><div class="row-actions">
          <button class="btn small secondary" data-tg="${p.id}" data-active="${p.isActive}">${p.isActive ? 'Deactivate' : 'Activate'}</button>
          <button class="btn small danger" data-del="${p.id}">Delete</button></div></td>
      </tr>`).join('')}</tbody></table>`;
    $('#prForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await VuttaAPI.post('/programmes', { title: $('#prTitle').value, language: $('#prLang').value, description: $('#prDesc').value });
        render();
      } catch (e) { msg($('#prMsg'), e.message); }
    });
    main().querySelectorAll('[data-tg]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.patch(`/programmes/${b.dataset.tg}`, { isActive: b.dataset.active !== 'true' }); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete programme? Its schedule slots will be removed too.')) return;
      try { await VuttaAPI.del(`/programmes/${b.dataset.del}`); render(); } catch (e) { alert(e.message); }
    }));
  },

  async schedule() {
    const [{ schedule }, { programmes }, { playlists }] = await Promise.all([
      VuttaAPI.get('/schedule'), VuttaAPI.get('/programmes?all=true'), VuttaAPI.get('/playlists')
    ]);
    main().innerHTML = `
      <h1>Schedule management</h1>
      <div class="card section-block">
        <h2>Add slot</h2>
        <form id="schForm" class="inline-form">
          <div class="field"><label>Programme</label>
            <select id="schProg">${programmes.map((p) => `<option value="${p.id}">${esc(p.title)}</option>`).join('')}</select></div>
          <div class="field"><label>Day</label>
            <select id="schDay">${DAYS.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select></div>
          <div class="field"><label>Start</label><input type="time" id="schStart" required></div>
          <div class="field"><label>End</label><input type="time" id="schEnd" required></div>
          <div class="field"><label>Playlist</label>
            <select id="schPl"><option value="">(AutoDJ fallback)</option>${playlists.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Live?</label>
            <select id="schLive"><option value="no">AutoDJ</option><option value="yes">Live RJ</option></select></div>
          <button class="btn" type="submit">Add</button>
          <div class="form-msg" id="schMsg"></div>
        </form>
      </div>
      <table class="data-table"><thead><tr><th>Day</th><th>Time</th><th>Programme</th><th>Source</th><th></th></tr></thead>
      <tbody>${schedule.map((s) => `<tr>
        <td>${s.dayName}</td><td>${s.startTime}–${s.endTime}</td><td>${esc(s.programmeTitle)}</td>
        <td>${s.isLive ? '<span class="pill warn">LIVE ' + esc(s.liveRjName || '') + '</span>' : esc(s.playlistName || 'AutoDJ fallback')}</td>
        <td><button class="btn small danger" data-del="${s.id}">Remove</button></td>
      </tr>`).join('')}</tbody></table>`;
    $('#schForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await VuttaAPI.post('/schedule', {
          programmeId: Number($('#schProg').value), dayOfWeek: Number($('#schDay').value),
          startTime: $('#schStart').value, endTime: $('#schEnd').value,
          playlistId: $('#schPl').value ? Number($('#schPl').value) : null,
          isLive: $('#schLive').value === 'yes'
        });
        render();
      } catch (e) { msg($('#schMsg'), e.message); }
    });
    main().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.del(`/schedule/${b.dataset.del}`); render(); } catch (e) { alert(e.message); }
    }));
  },

  async presenters() {
    const { presenters } = await VuttaAPI.get('/presenters?all=true');
    main().innerHTML = `
      <h1>Presenters / RJ management</h1>
      <div class="card section-block">
        <h2>Add presenter</h2>
        <form id="preForm" class="inline-form">
          <div class="field"><label>Name</label><input type="text" id="preName" required maxlength="100"></div>
          <div class="field" style="flex:2"><label>Shows</label><input type="text" id="preShows" maxlength="500"></div>
          <div class="field" style="flex:2"><label>Bio</label><input type="text" id="preBio" maxlength="500"></div>
          <button class="btn" type="submit">Add</button>
          <div class="form-msg" id="preMsg"></div>
        </form>
      </div>
      <table class="data-table"><thead><tr><th>Name</th><th>Shows</th><th>Status</th><th></th></tr></thead>
      <tbody>${presenters.map((p) => `<tr>
        <td>${esc(p.name)}</td><td>${esc(p.shows)}</td>
        <td><span class="pill ${p.isActive ? 'ok' : 'off'}">${p.isActive ? 'active' : 'inactive'}</span></td>
        <td><div class="row-actions">
          <button class="btn small secondary" data-tg="${p.id}" data-active="${p.isActive}">${p.isActive ? 'Hide' : 'Show'}</button>
          <button class="btn small danger" data-del="${p.id}">Delete</button></div></td>
      </tr>`).join('')}</tbody></table>`;
    $('#preForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await VuttaAPI.post('/presenters', { name: $('#preName').value, shows: $('#preShows').value, bio: $('#preBio').value });
        render();
      } catch (e) { msg($('#preMsg'), e.message); }
    });
    main().querySelectorAll('[data-tg]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.patch(`/presenters/${b.dataset.tg}`, { isActive: b.dataset.active !== 'true' }); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete presenter profile?')) return;
      try { await VuttaAPI.del(`/presenters/${b.dataset.del}`); render(); } catch (e) { alert(e.message); }
    }));
  },

  async stats() {
    const [cur, hist] = await Promise.all([
      VuttaAPI.get('/stats/listeners'), VuttaAPI.get('/stats/history?hours=24')
    ]);
    const points = hist.history;
    const maxL = Math.max(1, ...points.map((p) => p.listeners));
    const spark = points.map((p) => {
      const h = Math.round((p.listeners / maxL) * 40);
      return `<span style="display:inline-block;width:3px;height:${h}px;background:var(--accent);vertical-align:bottom"></span>`;
    }).join('');
    main().innerHTML = `
      <h1>Listener statistics</h1>
      <div class="stat-cards">
        <div class="stat-card"><div class="num">${cur.currentListeners === null ? '—' : cur.currentListeners}</div><div class="lbl">Listening now</div></div>
        <div class="stat-card"><div class="num">${cur.peakListeners}</div><div class="lbl">Peak (recorded)</div></div>
        <div class="stat-card"><div class="num">${cur.avg24h}</div><div class="lbl">Average 24h</div></div>
      </div>
      ${cur.notice ? `<p class="form-msg err">${esc(cur.notice)}</p>` : ''}
      <div class="card section-block"><h2>Listeners — last 24h (recorded snapshots)</h2>
        <div>${points.length ? spark : '<p>No history recorded yet. Snapshots are stored whenever the streaming server is reachable and a snapshot is requested.</p>'}</div>
        <button class="btn small secondary" style="margin-top:0.8rem" id="snapBtn">Record snapshot now</button>
        <div class="form-msg" id="snapMsg"></div>
      </div>
      <div class="card"><h2>Per-mount now</h2>
        ${cur.byMount.length ? `<table class="data-table"><thead><tr><th>Mount</th><th>Listeners</th></tr></thead>
        <tbody>${cur.byMount.map((m) => `<tr><td><code>${esc(m.mount)}</code></td><td>${m.listeners}</td></tr>`).join('')}</tbody></table>` : '<p>Stream server offline.</p>'}
      </div>`;
    $('#snapBtn').addEventListener('click', async () => {
      try {
        const r = await VuttaAPI.post('/stats/snapshot', {});
        msg($('#snapMsg'), r.recorded ? 'Snapshot recorded.' : 'Stream offline — nothing recorded.', r.recorded);
      } catch (e) { msg($('#snapMsg'), e.message); }
    });
  },

  async content() {
    const pages = ['home', 'about', 'privacy', 'terms'];
    main().innerHTML = `
      <h1>Website content</h1>
      <form class="card" id="contentForm">
        <div class="field"><label for="cPage">Page</label>
          <select id="cPage">${pages.map((p) => `<option>${p}</option>`).join('')}</select></div>
        <div class="field"><label for="cBody">Content</label><textarea id="cBody" rows="10" maxlength="20000"></textarea></div>
        <button class="btn" type="submit">Save content</button>
        <div class="form-msg" id="contentMsg"></div>
      </form>`;
    const loadPage = async () => {
      const data = await VuttaAPI.get(`/content/${$('#cPage').value}`);
      $('#cBody').value = data.sections.body || data.sections.welcome || '';
    };
    $('#cPage').addEventListener('change', loadPage);
    await loadPage();
    $('#contentForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const page = $('#cPage').value;
      const body = page === 'home' ? { welcome: $('#cBody').value } : { body: $('#cBody').value };
      try { await VuttaAPI.put(`/content/${page}`, body); msg($('#contentMsg'), 'Saved and published.', true); }
      catch (e) { msg($('#contentMsg'), e.message); }
    });
  },

  async contact() {
    const { messages } = await VuttaAPI.get('/contact-messages');
    main().innerHTML = `
      <h1>Contact messages</h1>
      ${messages.length ? `<table class="data-table"><thead><tr><th>Received</th><th>From</th><th>Subject</th><th>Message</th><th>Status</th><th></th></tr></thead>
      <tbody>${messages.map((m) => `<tr>
        <td>${esc(String(m.createdAt).slice(0, 16))}</td>
        <td>${esc(m.name)}<br><span class="meta">${esc(m.email)}</span></td>
        <td>${esc(m.subject)}</td>
        <td style="max-width:340px">${esc(m.message.slice(0, 160))}${m.message.length > 160 ? '…' : ''}</td>
        <td><span class="pill ${m.status === 'new' ? 'warn' : 'off'}">${m.status}</span></td>
        <td><div class="row-actions">
          <button class="btn small secondary" data-read="${m.id}">Mark read</button>
          <button class="btn small danger" data-arch="${m.id}">Archive</button></div></td>
      </tr>`).join('')}</tbody></table>` : '<p>No messages yet.</p>'}`;
    main().querySelectorAll('[data-read]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.patch(`/contact-messages/${b.dataset.read}`, { status: 'read' }); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-arch]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.patch(`/contact-messages/${b.dataset.arch}`, { status: 'archived' }); render(); } catch (e) { alert(e.message); }
    }));
  },

  async users() {
    const { users } = await VuttaAPI.get('/users');
    main().innerHTML = `
      <h1>User management</h1>
      <div class="card section-block">
        <h2>Create user</h2>
        <form id="userForm" class="inline-form">
          <div class="field"><label>Username</label><input type="text" id="uUser" required minlength="3" maxlength="60"></div>
          <div class="field"><label>Email</label><input type="email" id="uEmail" required></div>
          <div class="field"><label>Display name</label><input type="text" id="uName" required maxlength="100"></div>
          <div class="field"><label>Role</label>
            <select id="uRole">
              <option value="administrator">Administrator</option>
              <option value="radio_manager">Radio Manager</option>
              <option value="rj">RJ / Presenter</option>
            </select></div>
          <div class="field"><label>Password (10+ chars, letters+numbers)</label><input type="password" id="uPass" required minlength="10"></div>
          <button class="btn" type="submit">Create</button>
          <div class="form-msg" id="userMsg"></div>
        </form>
        <p class="meta">Note: only a Super Administrator can create other Super Administrators. Use your own account's role dropdown if you are super admin.</p>
      </div>
      <table class="data-table"><thead><tr><th>User</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead>
      <tbody>${users.map((u) => `<tr>
        <td>${esc(u.displayName)}<br><span class="meta">${esc(u.username)}</span></td>
        <td>${esc(u.email)}</td>
        <td>${esc(u.roleLabel)}</td>
        <td><span class="pill ${u.isActive ? 'ok' : 'off'}">${u.isActive ? 'active' : 'disabled'}</span></td>
        <td><div class="row-actions">
          ${u.id === currentUser.id ? '<span class="meta">(you)</span>' : `
          <button class="btn small secondary" data-tg="${u.id}" data-active="${u.isActive}">${u.isActive ? 'Disable' : 'Enable'}</button>
          <button class="btn small danger" data-reset="${u.id}">Reset password</button>`}
        </div></td>
      </tr>`).join('')}</tbody></table>`;
    $('#uRole');
    if (currentUser.role === 'super_admin') {
      $('#uRole').insertAdjacentHTML('afterbegin', '<option value="super_admin">Super Administrator</option>');
    }
    $('#userForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await VuttaAPI.post('/users', {
          username: $('#uUser').value, email: $('#uEmail').value, displayName: $('#uName').value,
          role: $('#uRole').value, password: $('#uPass').value
        });
        render();
      } catch (e) { msg($('#userMsg'), e.fields ? Object.values(e.fields)[0] : e.message); }
    });
    main().querySelectorAll('[data-tg]').forEach((b) => b.addEventListener('click', async () => {
      try { await VuttaAPI.patch(`/users/${b.dataset.tg}`, { isActive: b.dataset.active !== 'true' }); render(); } catch (e) { alert(e.message); }
    }));
    main().querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', async () => {
      const pw = prompt('New password (10+ chars, letters and numbers):');
      if (!pw) return;
      try { await VuttaAPI.post(`/users/${b.dataset.reset}/reset-password`, { newPassword: pw }); alert('Password reset. All their sessions were logged out.'); }
      catch (e) { alert(e.message); }
    }));
  },

  async logs() {
    main().innerHTML = `
      <h1>System logs</h1>
      <div class="toolbar">
        <button class="btn small" data-kind="audit">Audit log</button>
        <button class="btn small secondary" data-kind="system">System log</button>
        <span id="logKind" class="meta"></span>
      </div>
      <div class="card" id="logBox"><p>Loading…</p></div>`;
    const load = async (kind) => {
      $('#logBox').innerHTML = '<p>Loading…</p>';
      const data = await VuttaAPI.get(`/logs?kind=${kind}&limit=200`);
      $('#logKind').textContent = kind === 'audit' ? 'Security & action audit trail' : 'Application system log';
      $('#logBox').innerHTML = data.logs.length ? data.logs.map((l) => {
        if (kind === 'audit') {
          return `<div class="log-line">[${esc(String(l.createdAt))}] ${esc(l.username || 'system')} → <strong>${esc(l.action)}</strong> ${esc(l.detail || '')} ${esc(l.ip || '')}</div>`;
        }
        return `<div class="log-line lvl-${l.level}">[${esc(String(l.createdAt))}] ${esc(l.level.toUpperCase())} ${esc(l.source)}: ${esc(l.message)}</div>`;
      }).join('') : '<p>No log entries yet.</p>';
    };
    main().querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => load(b.dataset.kind)));
    await load('audit');
  },

  async backups() {
    const { backups, backupDir } = await VuttaAPI.get('/backups');
    main().innerHTML = `
      <h1>Backup &amp; restore</h1>
      <div class="card section-block">
        <h2>Create backup</h2>
        <form id="bkForm" class="inline-form">
          <div class="field"><label>Label (optional)</label><input type="text" id="bkLabel" maxlength="40"></div>
          <button class="btn" type="submit">Create backup now</button>
          <div class="form-msg" id="bkMsg"></div>
        </form>
        <p class="meta">Backups contain the database (VACUUM INTO copy), playlist files and site content JSON, written to <code>${esc(backupDir)}</code> on the server. Restore procedure: docs/backup-recovery.md.</p>
      </div>
      <table class="data-table"><thead><tr><th>Backup</th><th>Created</th><th>Label</th></tr></thead>
      <tbody>${backups.map((b) => `<tr><td><code>${esc(b.name)}</code></td><td>${esc(String(b.created_at || '').slice(0, 19))}</td><td>${esc(b.label || '—')}</td></tr>`).join('')}</tbody></table>
      ${backups.length ? '' : '<p>No backups yet.</p>'}`;
    $('#bkForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const r = await VuttaAPI.post('/backups', { label: $('#bkLabel').value });
        msg($('#bkMsg'), `Backup created: ${r.name}`, true);
        setTimeout(render, 800);
      } catch (e) { msg($('#bkMsg'), e.message); }
    });
  }
};

/* ---------------- Auth ---------------- */

async function boot() {
  try {
    const me = await VuttaAPI.me();
    currentUser = me.user;
    VuttaAPI.setCsrf(me.csrfToken);
    render();
  } catch (_) {
    $('#loginView').style.display = 'block';
  }
}

$('#loginForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const m = $('#loginMsg');
  msg(m, 'Signing in…');
  try {
    const data = await VuttaAPI.login($('#luser').value.trim(), $('#lpass').value);
    currentUser = data.user;
    m.textContent = '';
    $('#lpass').value = '';
    render();
  } catch (e) {
    msg(m, e.message);
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  try { await VuttaAPI.logout(); } catch (_) { /* session already gone */ }
  currentUser = null;
  $('#adminView').style.display = 'none';
  $('#headerRight').style.display = 'none';
  $('#loginView').style.display = 'block';
  $('#loginMsg').textContent = '';
});

document.addEventListener('auth:expired', () => {
  currentUser = null;
  $('#adminView').style.display = 'none';
  $('#loginView').style.display = 'block';
});

boot();
