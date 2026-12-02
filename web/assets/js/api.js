'use strict';

const API_ORIGIN = String(
  window.API_BASE || 'https://vutta-radio-api.helpaboutus.workers.dev'
).replace(/\/+$/, '');

const API_BASE = API_ORIGIN.endsWith('/api')
  ? API_ORIGIN
  : API_ORIGIN + '/api';

let csrfToken = null;

function normalizeAuth(data) {
  if (data && data.user) {
    data.user.displayName =
      data.user.display_name || data.user.displayName || data.user.username;
  }
  return data;
}

async function api(path, { method = 'GET', body = null, headers = {} } = {}) {
  const opts = {
    method,
    headers: { ...headers },
    credentials: 'include'
  };

  if (body !== null) {
    if (body instanceof FormData || body instanceof Blob) {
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

  try {
    data = await res.json();
  } catch (_) {}

  if (res.status === 401 && !path.startsWith('/auth')) {
    document.dispatchEvent(new CustomEvent('auth:expired'));
  }

  if (!res.ok) {
    const err = new Error(
      (data && (data.message || data.error)) || `Request failed (${res.status})`
    );
    err.status = res.status;
    err.fields = data && data.fields;
    throw err;
  }

  return data;
}

window.VuttaAPI = {
  setCsrf(token) {
    csrfToken = token || null;
  },

  get(path) {
    return api(path);
  },

  post(path, body) {
    return api(path, { method: 'POST', body });
  },

  put(path, body) {
    return api(path, { method: 'PUT', body });
  },

  patch(path, body) {
    return api(path, { method: 'PATCH', body });
  },

  del(path) {
    return api(path, { method: 'DELETE' });
  },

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
    const data = normalizeAuth(await api('/auth/login', {
      method: 'POST',
      body: { username, password }
    }));
    csrfToken = data.csrf_token || data.csrfToken || null;
    return data;
  },

  logout: () => api('/auth/logout', { method: 'POST' }),

  me: async () => {
    const data = normalizeAuth(await api('/auth/me'));
    csrfToken = data.csrf_token || data.csrfToken || null;
    return data;
  }
};
