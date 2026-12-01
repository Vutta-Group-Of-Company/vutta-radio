'use strict';

const fs = require('fs');
const path = require('path');
const { db, log } = require('../db');
const config = require('../config');

function sanitizeSlug(slug) {
  return String(slug).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 80) || 'playlist';
}

function playlistFilePath(playlist) {
  return path.join(config.playlistDir, `${sanitizeSlug(playlist.slug)}.m3u8`);
}

function trackPaths(playlistId) {
  return db.prepare(`
    SELECT t.filepath FROM playlist_tracks pt
    JOIN tracks t ON t.id = pt.track_id
    WHERE pt.playlist_id = ?
    ORDER BY pt.position`).all(playlistId).map((r) => r.filepath);
}

function writeM3u(file, paths) {
  fs.mkdirSync(config.playlistDir, { recursive: true });
  const body = paths.length ? paths.join('\n') + '\n' : '';
  fs.writeFileSync(file, '#EXTM3U\n' + body, { mode: 0o644 });
}

function writePlaylistFile(playlist) {
  const file = playlistFilePath(playlist);
  writeM3u(file, trackPaths(playlist.id));
  db.prepare("UPDATE playlists SET liquidsoap_file = ?, updated_at = datetime('now') WHERE id = ?")
    .run(file, playlist.id);
  writeLiquidsoapEntryFiles();
  return file;
}

/*
 * Liquidsoap watches exactly two files: main.m3u8 (the active fallback
 * playlist selected in the admin UI) and fallback.m3u8 (same content;
 * safety net). Every playlist change regenerates them.
 */
function writeLiquidsoapEntryFiles() {
  const fallback = db.prepare('SELECT id FROM playlists WHERE is_fallback = 1 ORDER BY id LIMIT 1').get();
  const paths = fallback ? trackPaths(fallback.id) : [];
  try {
    writeM3u(path.join(config.playlistDir, 'main.m3u8'), paths);
    writeM3u(path.join(config.playlistDir, 'fallback.m3u8'), paths);
  } catch (e) {
    log('warn', 'playlist', `Could not write liquidsoap entry playlists: ${e.message}`);
  }
}

function deletePlaylistFile(playlist) {
  const p = playlistFilePath(playlist);
  try {
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } catch (e) {
    log('warn', 'playlist', `Could not delete playlist file ${p}: ${e.message}`);
  }
  writeLiquidsoapEntryFiles();
}

module.exports = { writePlaylistFile, deletePlaylistFile, playlistFilePath, sanitizeSlug, writeLiquidsoapEntryFiles };
