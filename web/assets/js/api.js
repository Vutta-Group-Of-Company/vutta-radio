'use strict';

const API_BASE = (window.API_BASE || '') + '/api';
let csrfToken = null;

async function api(path, { method = 'GET', body = null, headers = {} } = {}) {
  const opts = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (body !== null) {
    if (body instanceof FormData) {
      opts.body = body;
    } else {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
  }
  if (csrfToken && method !== 'GET' && method !== 'HEAD') {
    opts.headers['X-CSRF-Token'] = csrfToken;
  }
  const res = await fetch(`${API_BASE}${path}`, opts);
  let data = null;
  try { data = await res.json(); } catch (_) { /* non-JSON */ }
  if (res.status === 401 && !path.startsWith('/auth')) {
    document.dispatchEvent(new CustomEvent('auth:expired'));
  }
  if (!res.ok) {
    const err = new Error((data && data.error) || `Request failed (${res.status})`);
    err.status = res.status;
    err.fields = data && data.fields;
    throw err;
  }
  return data;
}

window.VuttaAPI = {
  setCsrf(token) { csrfToken = token; },
  get(path) { return api(path); },
  post(path, body) { return api(path, { method: 'POST', body }); },
  put(path, body) { return api(path, { method: 'PUT', body }); },
  patch(path, body) { return api(path, { method: 'PATCH', body }); },
  del(path) { return api(path, { method: 'DELETE' }); },
  uploadAudio(track, file) {
    return api('/tracks', {
      method: 'POST',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
        'X-Track-Title': track.title,
        'X-Track-Artist': track.artist || 'Unknown Artist',
        'X-Track-Album': track.album || '',
        'X-Track-Filename': file.name
      },
      body: file
    });
  },
  login: async (username, password) => {
    const data = await api('/login', { method: 'POST', body: { username, password } });
    csrfToken = data.csrfToken;
    return data;
  },
  logout: () => api('/logout', { method: 'POST' }),
  me: () => api('/me')
};
