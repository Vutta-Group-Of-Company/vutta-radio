import { HttpError } from './http.js';

export class ValidationError extends HttpError {
  constructor(message, details) { super(400, 'validation_error', message, details); }
}

export function str(body, name, { min = 1, max = 5000, optional = false, fallback = null } = {}) {
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return fallback;
    throw new ValidationError(`Field "${name}" is required`);
  }
  if (typeof raw !== 'string') throw new ValidationError(`Field "${name}" must be a string`);
  const v = raw.trim();
  if (v.length < min) throw new ValidationError(`Field "${name}" must be at least ${min} characters`);
  if (v.length > max) throw new ValidationError(`Field "${name}" must be at most ${max} characters`);
  return v;
}

export function int(body, name, { min = -2147483648, max = 2147483647, optional = false, fallback = null } = {}) {
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return fallback;
    throw new ValidationError(`Field "${name}" is required`);
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ValidationError(`Field "${name}" must be an integer between ${min} and ${max}`);
  }
  return n;
}

export function num(body, name, { min = 0, max = 1e9, optional = false, fallback = null } = {}) {
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return fallback;
    throw new ValidationError(`Field "${name}" is required`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ValidationError(`Field "${name}" must be a number between ${min} and ${max}`);
  }
  return n;
}

export function bool(body, name, { optional = false, fallback = null } = {}) {
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return fallback;
    throw new ValidationError(`Field "${name}" is required`);
  }
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  if (raw === 1 || raw === 0) return raw;
  if (raw === 'true' || raw === '1') return 1;
  if (raw === 'false' || raw === '0') return 0;
  throw new ValidationError(`Field "${name}" must be a boolean`);
}

export function enumVal(body, name, allowed, { optional = false, fallback = null } = {}) {
  const raw = body?.[name];
  if (raw === undefined || raw === null || raw === '') {
    if (optional) return fallback;
    throw new ValidationError(`Field "${name}" is required`);
  }
  if (!allowed.includes(raw)) throw new ValidationError(`Field "${name}" must be one of: ${allowed.join(', ')}`);
  return raw;
}

export function email(body, name = 'email', { optional = false } = {}) {
  const v = str(body, name, { max: 254, optional });
  if (v === null) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new ValidationError(`Field "${name}" must be a valid email address`);
  return v.toLowerCase();
}

export function slug(body, name = 'slug', { optional = false, fallback = null } = {}) {
  const v = str(body, name, { min: 2, max: 100, optional });
  if (v === null) return fallback;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) {
    throw new ValidationError(`Field "${name}" must be lowercase letters, numbers and hyphens`);
  }
  return v;
}

export function time(body, name) {
  const v = str(body, name, { max: 8 });
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new ValidationError(`Field "${name}" must be HH:MM (24-hour)`);
  return v;
}

export function url(body, name, { optional = false, fallback = null } = {}) {
  const v = str(body, name, { max: 2048, optional });
  if (v === null) return fallback;
  let u;
  try { u = new URL(v); } catch { throw new ValidationError(`Field "${name}" must be a valid URL`); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    throw new ValidationError(`Field "${name}" must be an http(s) URL`);
  }
  return v;
}
