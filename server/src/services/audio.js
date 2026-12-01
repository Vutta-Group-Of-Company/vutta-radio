'use strict';

const fs = require('fs');
const path = require('path');
const { ValidationError } = require('../middleware/validate');
const config = require('../config');

const ALLOWED_MIME = new Set([
  'audio/mpeg', 'audio/mp3',
  'audio/aac', 'audio/aacp',
  'audio/ogg', 'application/ogg', 'audio/vorbis',
  'audio/wav', 'audio/x-wav', 'audio/wave',
  'audio/flac', 'audio/x-flac'
]);

const EXT_MIME = {
  '.mp3': 'audio/mpeg',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac'
};

const MAGIC = [
  { test: (b) => b.length > 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0, mime: 'audio/mpeg', ext: '.mp3' },
  { test: (b) => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WAVE', mime: 'audio/wav', ext: '.wav' },
  { test: (b) => b.slice(0, 4).toString('ascii') === 'OggS', mime: 'audio/ogg', ext: '.ogg' },
  { test: (b) => b.slice(0, 4).toString('ascii') === 'fLaC', mime: 'audio/flac', ext: '.flac' },
  { test: (b) => b.slice(4, 8).toString('ascii') === 'ftyp', mime: 'audio/aac', ext: '.aac' },
  { test: (b) => b.slice(0, 3).toString('ascii') === 'ID3', mime: 'audio/mpeg', ext: '.mp3' }
];

function validateAudioUpload(filename, buffer) {
  const ext = path.extname(filename || '').toLowerCase();
  if (!EXT_MIME[ext]) {
    throw new ValidationError({ file: `Unsupported file type "${ext || 'none'}". Allowed: ${Object.keys(EXT_MIME).join(', ')}` });
  }
  if (buffer.length === 0) {
    throw new ValidationError({ file: 'Empty file' });
  }
  if (buffer.length > config.maxUploadBytes) {
    throw new ValidationError({ file: `File exceeds ${Math.floor(config.maxUploadBytes / 1024 / 1024)} MB limit` });
  }
  const magic = MAGIC.find((m) => m.test(buffer));
  if (!magic) {
    throw new ValidationError({ file: 'File content does not look like a valid audio file' });
  }
  if (magic.ext !== ext && !(ext === '.aac' && magic.mime === 'audio/mpeg')) {
    throw new ValidationError({ file: `File extension "${ext}" does not match detected content type (${magic.mime})` });
  }
  const base = path.basename(filename).slice(0, 180).replace(/[^A-Za-z0-9._-]+/g, '_');
  const stored = `${Date.now()}-${Math.floor(Math.random() * 1e9)}-${base}`;
  return {
    storedName: stored,
    mime: magic.mime,
    ext
  };
}

function saveAudioFile(storedName, buffer) {
  fs.mkdirSync(config.musicDir, { recursive: true });
  const filepath = path.join(config.musicDir, storedName);
  if (!filepath.startsWith(path.resolve(config.musicDir))) {
    throw new ValidationError({ file: 'Invalid storage path' });
  }
  fs.writeFileSync(filepath, buffer, { mode: 0o640 });
  return filepath;
}

module.exports = { validateAudioUpload, saveAudioFile, ALLOWED_MIME, EXT_MIME, MAGIC };
