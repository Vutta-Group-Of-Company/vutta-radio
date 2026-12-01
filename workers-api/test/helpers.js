import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { handleApi } from '../src/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MIGRATION = readFileSync(join(__dirname, '..', 'migrations', '0001_init.sql'), 'utf8');

export class D1Shim {
  constructor(db) { this.db = db; }

  _norm(params) {
    return params.map((p) => p === undefined ? null : p === true ? 1 : p === false ? 0 : p);
  }

  prepare(sql) {
    const db = this.db;
    return {
      bind: (...params) => {
        const args = this._norm(params);
        return {
          async run() {
            const info = db.prepare(sql).run(...args);
            return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
          },
          async all() { return { results: db.prepare(sql).all(...args) }; },
          async first(col) {
            const row = db.prepare(sql).get(...args);
            if (col === undefined) return row ?? null;
            return row ? (row[col] ?? null) : null;
          },
          async raw() { return db.prepare(sql).all(...args).map((r) => Object.values(r)); }
        };
      },
      async run(...params) { return this.bind(...params).run(); },
      async all(...params) { return this.bind(...params).all(); },
      async first(...params) { return this.bind(...params).first(); },
      async raw(...params) { return this.bind(...params).raw(); }
    };
  }

  async batch(statements) {
    const out = [];
    for (const stmt of statements) out.push(await stmt.run());
    return out;
  }

  async exec(sql) { this.db.exec(sql); return { success: true }; }
}

export function makeEnv(overrides = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(MIGRATION);
  const env = {
    DB: new D1Shim(db),
    ALLOWED_ORIGIN: 'https://vuttaradio.pages.dev,http://localhost:8788',
    STREAM_STATUS_URL: '',
    STREAM_PUBLIC_URL: 'https://stream.example.test/autodj',
    STREAM_MOUNT: '/autodj',
    COOKIE_SECURE: 'false',
    SESSION_TTL_HOURS: '12',
    ...overrides
  };
  return env;
}

let ipCounter = 0;

export class Client {
  constructor(env, { ip } = {}) {
    this.env = env;
    this.ip = ip || `10.0.0.${++ipCounter}`;
    this.cookie = null;
    this.csrf = null;
  }

  async req(method, path, body, extraHeaders = {}) {
    const headers = { 'User-Agent': 'vutta-test', ...extraHeaders };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers['Cookie'] = `vutta_session=${this.cookie}`;
    if (this.csrf && !extraHeaders['X-CSRF-Token']) headers['X-CSRF-Token'] = this.csrf;
    headers['CF-Connecting-IP'] = this.ip;
    const request = new Request(`http://api.local${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const res = await handleApi(request, this.env);
    const setCookie = res.headers.get('Set-Cookie');
    if (setCookie) {
      const m = setCookie.match(/vutta_session=([^;]*)/);
      if (m) this.cookie = m[1] || null;
      if (m && !m[1]) this.cookie = null;
    }
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (data && typeof data === 'object' && data.csrf_token) this.csrf = data.csrf_token;
    return { status: res.status, data, headers: res.headers, text };
  }

  get(path, h) { return this.req('GET', path, undefined, h); }
  post(path, body, h) { return this.req('POST', path, body, h); }
  put(path, body, h) { return this.req('PUT', path, body, h); }
  del(path, h) { return this.req('DELETE', path, undefined, h); }

  async login(username, password) {
    const r = await this.post('/api/auth/login', { username, password });
    if (r.data && r.data.csrf_token) this.csrf = r.data.csrf_token;
    return r;
  }
}

export async function bootstrapAdmin(env, { username = 'root.admin', password = 'Bootstrap#2026x' } = {}) {
  const client = new Client(env);
  const r = await client.post('/api/auth/bootstrap', {
    username, email: 'root@vuttaradio.in', password, display_name: 'Bootstrap Admin'
  });
  if (r.status !== 201) throw new Error(`bootstrap failed: ${JSON.stringify(r.data)}`);
  return client;
}

export function makeIcecastFixture(statusObj) {
  return new Response(JSON.stringify(statusObj), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
