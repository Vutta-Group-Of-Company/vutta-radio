'use strict';

const express = require('express');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const { securityHeaders } = require('./middleware/http');
const { sessionMiddleware } = require('./middleware/session');
const { csrfMiddleware } = require('./middleware/csrf');
const { apiLimiter } = require('./middleware/limiters');
const { errorHandler } = require('./middleware/validate');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(securityHeaders);
  app.use(sessionMiddleware);

  app.use('/api', apiLimiter);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', csrfMiddleware);

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'vutta-radio-api', time: new Date().toISOString() });
  });

  app.use('/api', require('./routes/auth'));
  const bind = (p, r) => app.use(`/api/${p}`, r);
  bind('users', require('./routes/users'));
  bind('', require('./routes/station'));
  bind('', require('./routes/tracks'));
  bind('', require('./routes/playlists'));
  bind('', require('./routes/programmes'));
  bind('', require('./routes/schedule'));
  bind('', require('./routes/presenters'));
  bind('', require('./routes/podcasts'));
  bind('', require('./routes/listeners'));
  bind('', require('./routes/content'));
  bind('', require('./routes/contact'));
  bind('', require('./routes/broadcast'));
  bind('', require('./routes/ops'));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  const webDir = path.resolve(__dirname, '..', '..', 'web');
  if (fs.existsSync(webDir)) {
    app.use(express.static(webDir, {
      index: 'index.html',
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (filePath.endsWith('sw.js') || filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      }
    }));
  }

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
