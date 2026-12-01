'use strict';

const config = require('../config');
const { createRateLimiter } = require('./rateLimit');

const apiLimiter = createRateLimiter({ windowMs: config.rateLimit.windowMs, max: config.rateLimit.apiMax });
const authLimiter = createRateLimiter({ windowMs: config.rateLimit.windowMs, max: config.rateLimit.authMax });
const contactLimiter = createRateLimiter({ windowMs: config.rateLimit.windowMs, max: config.rateLimit.contactMax });
const listenerLimiter = createRateLimiter({ windowMs: 60 * 60 * 1000, max: config.rateLimit.listenerMax });

module.exports = { apiLimiter, authLimiter, contactLimiter, listenerLimiter };
