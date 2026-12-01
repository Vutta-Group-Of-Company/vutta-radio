'use strict';

function createRateLimiter({ windowMs, max, keyFn = (req) => req.ip } = {}) {
  const hits = new Map();
  let lastSweep = Date.now();

  function sweep(now) {
    for (const [k, entry] of hits) {
      if (entry.reset <= now) hits.delete(k);
    }
  }

  return function rateLimit(req, res, next) {
    const now = Date.now();
    if (now - lastSweep > windowMs * 2) {
      sweep(now);
      lastSweep = now;
    }
    const key = keyFn(req) || 'unknown';
    let entry = hits.get(key);
    if (!entry || entry.reset <= now) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.reset / 1000)));
    if (entry.count > max) {
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    next();
  };
}

module.exports = { createRateLimiter };
