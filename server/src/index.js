'use strict';

const { createApp } = require('./app');
const config = require('./config');
const { db, log } = require('./db');

const app = createApp();
config.ensureDirs();

setInterval(() => {
  try {
    db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  } catch (e) {
    log('warn', 'server', `Session purge failed: ${e.message}`);
  }
}, 30 * 60 * 1000).unref();

app.listen(config.port, () => {
  console.log(`VUTTA RADIO API listening on port ${config.port} (${config.env})`);
  log('info', 'server', `API started on port ${config.port}`);
});

process.on('unhandledRejection', (err) => {
  log('error', 'server', `Unhandled rejection: ${err && err.message}`);
});

module.exports = app;
