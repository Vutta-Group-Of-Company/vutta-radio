'use strict';

class ValidationError extends Error {
  constructor(fields) {
    super('Validation failed');
    this.status = 400;
    this.fields = fields;
  }
}

function str(v, { name, required = true, min = 1, max = 255, pattern = null, allowEmpty = false } = {}) {
  if (v === undefined || v === null) {
    if (required) throw new ValidationError({ [name]: 'This field is required' });
    return '';
  }
  if (typeof v !== 'string') throw new ValidationError({ [name]: 'Must be a string' });
  const trimmed = v.trim();
  if (!allowEmpty && trimmed.length < min) {
    throw new ValidationError({ [name]: required && trimmed.length === 0 ? 'This field is required' : `Must be at least ${min} characters` });
  }
  if (trimmed.length > max) throw new ValidationError({ [name]: `Must be at most ${max} characters` });
  if (pattern && !pattern.test(trimmed)) throw new ValidationError({ [name]: 'Invalid format' });
  return trimmed;
}

function int(v, { name, required = true, min = -2147483648, max = 2147483647, def = null } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required && def === null) throw new ValidationError({ [name]: 'This field is required' });
    return def;
  }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ValidationError({ [name]: `Must be an integer between ${min} and ${max}` });
  }
  return n;
}

function num(v, { name, required = true, min = -1e12, max = 1e12, def = null } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required && def === null) throw new ValidationError({ [name]: 'This field is required' });
    return def;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new ValidationError({ [name]: 'Must be a finite number' });
  }
  return n;
}

function bool(v, { name, def = false } = {}) {
  if (v === undefined || v === null || v === '') return def;
  if (typeof v === 'boolean') return v;
  if (v === 'true' || v === 1 || v === '1') return true;
  if (v === 'false' || v === 0 || v === '0') return false;
  throw new ValidationError({ [name]: 'Must be a boolean' });
}

function enumVal(v, { name, values, required = true, def = null } = {}) {
  if (v === undefined || v === null || v === '') {
    if (required && def === null) throw new ValidationError({ [name]: 'This field is required' });
    return def;
  }
  if (!values.includes(v)) throw new ValidationError({ [name]: `Must be one of: ${values.join(', ')}` });
  return v;
}

function email(v, { name, required = true } = {}) {
  const s = str(v, { name, required, max: 254 });
  if (!s) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw new ValidationError({ [name]: 'Invalid email address' });
  return s.toLowerCase();
}

function slug(v, { name, max = 100 } = {}) {
  const s = str(v, { name, max });
  const out = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!out) throw new ValidationError({ [name]: 'Cannot be converted to a slug' });
  return out.slice(0, max);
}

function time(v, { name, required = true } = {}) {
  const s = str(v, { name, required, max: 5 });
  if (!s) return '';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new ValidationError({ [name]: 'Must be HH:MM (24h)' });
  return s;
}

const SAFE_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;

function safeFilename(v, { name }) {
  const s = str(v, { name, max: 200 });
  if (!SAFE_FILENAME.test(s) || s.includes('..')) {
    throw new ValidationError({ [name]: 'Invalid filename' });
  }
  return s;
}

function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  if (err instanceof ValidationError) {
    return res.status(400).json({ error: err.message, fields: err.fields });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  const { log } = require('../db');
  log('error', 'http', `${req.method} ${req.path}: ${err.message}`);
  if (req.app.get('env') !== 'test') console.error(err);
  res.status(err.status || 500).json({ error: err.expose ? err.message : 'Internal server error' });
}

module.exports = { ValidationError, str, int, num, bool, enumVal, email, slug, time, safeFilename, errorHandler };
