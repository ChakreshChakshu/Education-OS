const Fastify = require('fastify');
const cors = require('@fastify/cors');
const cookie = require('@fastify/cookie');
const helmet = require('@fastify/helmet');
const middie = require('@fastify/middie');
const dotenv = require('dotenv');
const healthRoutes = require('./routes/health');
const uploadRoutes = require('./routes/uploads');
const { container } = require('./bootstrap/container');
const { registerProviders } = require('./bootstrap/providers');
const { registerServices } = require('./bootstrap/services');
const internalV1Routes = require('./routes/v1/internal');
const publicV1Routes = require('./routes/v1/public');
const adminV1Routes = require('./routes/v1/admin');
const { verifyCsrf } = require('./middleware/csrf');
const { registerRateLimiters } = require('./middleware/rateLimiters');
const { requestLogDetails } = require('./bootstrap/requestLogging');

dotenv.config();

// Composition Root Registration
registerProviders(container);
registerServices(container);

const trustedProxies = (process.env.API_TRUSTED_PROXIES || '').split(',').map((proxy) => proxy.trim()).filter(Boolean);
const fastify = Fastify({
  logger: { serializers: { req: requestLogDetails } },
  bodyLimit: 1024 * 1024,
  trustProxy: trustedProxies.length > 0 ? trustedProxies : false
});

fastify.setErrorHandler((error, request, reply) => {
  if (error.statusCode >= 400 && error.statusCode < 500) return reply.send(error);
  request.log.error({ err: error }, 'API request failed');
  return reply.code(500).send({ success: false, error: 'Could not process the request.' });
});

async function start() {
  await fastify.register(helmet);
  await fastify.register(middie);
  registerRateLimiters(fastify, { trustedProxies });

  // credentials:true + an explicit origin (never '*') are both required for the
  // browser to accept and send httpOnly auth cookies cross-port (web:3000 -> api:3001).
  await fastify.register(cors, {
    origin: process.env.WEB_ORIGIN || 'http://localhost:3000',
    credentials: true
  });

  await fastify.register(cookie, {
    secret: process.env.COOKIE_SECRET // only needed for signed cookies; unused here
  });

  // Double-submit CSRF check for any cookie-authenticated, state-changing request.
  // Bearer-header clients (mobile/API) never carry our cookies, so they're unaffected.
  fastify.addHook('onRequest', verifyCsrf);

  let shuttingDown = false;
  await fastify.register(healthRoutes, { container, isShuttingDown: () => shuttingDown });
  await fastify.register(uploadRoutes, { container });

  // Register versioned route handlers
  await fastify.register(internalV1Routes, { prefix: '/api/v1/internal', container });
  await fastify.register(publicV1Routes, { prefix: '/api/v1/public', container });
  await fastify.register(adminV1Routes, { prefix: '/api/v1/admin', container });

  let shutdownPromise = null;
  const shutdown = (signal) => {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    console.log(`\n[Fastify API] ${signal} received, draining requests and shutting down...`);
    const forceTimer = setTimeout(() => {
      console.error('[Fastify API] Graceful shutdown timed out, forcing exit.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    shutdownPromise = (async () => {
      try {
        await fastify.close();
        if (container.has('DatabaseClient')) {
          await container.resolve('DatabaseClient').disconnect();
        }
        clearTimeout(forceTimer);
        console.log('[Fastify API] Graceful shutdown complete.');
        process.exit(0);
      } catch (err) {
        clearTimeout(forceTimer);
        console.error('[Fastify API] Error during graceful shutdown:', err);
        process.exit(1);
      }
    })();
    return shutdownPromise;
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  const PORT = process.env.PORT || 3001;
  try {
    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    console.log(`[Fastify API] Server running at http://localhost:${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

start();
