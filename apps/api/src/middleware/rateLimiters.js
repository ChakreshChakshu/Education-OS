const { rateLimit } = require('express-rate-limit');

/**
 * Resolves the client IP safely from Fastify/middie raw IncomingMessage.
 */
function resolveClientIp(req, trustedProxies = []) {
  if (trustedProxies.length > 0 && typeof req.headers?.['x-forwarded-for'] === 'string') {
    const first = req.headers['x-forwarded-for'].split(',')[0].trim();
    if (first) return first;
  }
  return req.ip || req.socket?.remoteAddress || '127.0.0.1';
}

/**
 * Wraps express-rate-limit so it works seamlessly inside Fastify's @fastify/middie layer
 * (including fastify.inject in tests where Express-specific req/res helpers are absent).
 */
function createExpressLimiter({ windowMs, max, trustedProxies = [], message = 'Too many requests, please try again later.' }) {
  const limiter = rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    validate: {
      ip: false,
      trustProxy: false,
      xForwardedForHeader: false
    },
    keyGenerator: (req) => resolveClientIp(req, trustedProxies),
    handler: (_req, res) => {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ success: false, error: message }));
    }
  });

  return function middieRateLimitAdapter(req, res, next) {
    if (!req.ip) {
      req.ip = resolveClientIp(req, trustedProxies);
    }
    if (typeof res.status !== 'function') {
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
    }
    if (typeof res.send !== 'function') {
      res.send = (body) => {
        if (typeof body === 'object' && body !== null) {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        } else {
          res.end(body);
        }
        return res;
      };
    }
    return limiter(req, res, next);
  };
}

function registerRateLimiters(fastify, { trustedProxies = [] } = {}) {
  const opts = (windowMs, max, message) =>
    createExpressLimiter({ windowMs, max, trustedProxies, message });

  // Strict per-endpoint limits
  fastify.use('/api/v1/public/auth/login', opts(60 * 1000, 10, 'Too many login attempts. Please try again in a minute.'));
  fastify.use('/api/v1/public/auth/register', opts(15 * 60 * 1000, 5, 'Too many registration attempts. Please try again later.'));
  fastify.use('/api/v1/public/auth/forgot-password', opts(15 * 60 * 1000, 5, 'Too many password reset requests. Please try again later.'));
  fastify.use('/api/v1/public/auth/verify-reset-token', opts(60 * 1000, 15, 'Too many token verification attempts.'));
  fastify.use('/api/v1/public/auth/reset-password', opts(60 * 1000, 10, 'Too many password reset attempts.'));
  fastify.use('/api/v1/internal/users/change-password', opts(15 * 60 * 1000, 10, 'Too many password change attempts.'));
  fastify.use('/api/v1/internal/media/presign', opts(60 * 1000, 30, 'Too many upload requests. Please slow down.'));
  fastify.use('/api/v1/internal/media/upload', opts(60 * 1000, 20, 'Too many upload requests. Please slow down.'));
  fastify.use('/api/v1/internal/media/confirm', opts(60 * 1000, 30, 'Too many upload confirmation requests.'));

  // Global API baseline rate limit
  const globalMax = Math.max(10, parseInt(process.env.RATE_LIMIT_GLOBAL_MAX || '120', 10) || 120);
  fastify.use('/api', opts(60 * 1000, globalMax, 'Rate limit exceeded. Please try again shortly.'));
}

module.exports = { createExpressLimiter, registerRateLimiters };
