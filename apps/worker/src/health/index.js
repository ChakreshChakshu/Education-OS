const http = require('node:http');
const { createLogger } = require('@eos/infra-logger');
const { setGauge, renderPrometheusMetrics } = require('@eos/infra-monitoring');

async function probeDatabase(dbClient, timeoutMs = 3000) {
  if (!dbClient || typeof dbClient.query !== 'function') return false;
  let timer;
  try {
    await Promise.race([
      dbClient.query('SELECT 1'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Database liveness query timed out')), timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      })
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function startHealthServer(options = {}) {
  const logger = options.logger || createLogger({ service: 'eos-worker', component: 'health' });
  const port = options.port !== undefined ? Number(options.port) : Number(process.env.WORKER_HEALTH_PORT || 3002);
  const host = options.host || process.env.WORKER_HEALTH_HOST || '0.0.0.0';
  const dbClient = options.dbClient;
  const workerPool = options.workerPool;
  const outboxPublisher = options.outboxPublisher;
  const isShuttingDown = options.isShuttingDown || (() => false);

  const server = http.createServer(async (req, res) => {
    const reqPath = (req.url || '/').split('?')[0];

    if (req.method !== 'GET') {
      return sendJson(res, 405, { error: 'Method not allowed' });
    }

    if (reqPath === '/health' || reqPath === '/health/live') {
      return sendJson(res, 200, {
        status: 'ok',
        service: 'eos-worker',
        pid: process.pid,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString()
      });
    }

    if (reqPath === '/ready' || reqPath === '/health/ready') {
      if (isShuttingDown()) {
        return sendJson(res, 503, {
          status: 'shutting_down',
          checks: { database: 'draining', workerPool: 'draining', outboxPublisher: 'draining' },
          timestamp: new Date().toISOString()
        });
      }

      const dbOk = await probeDatabase(dbClient);
      const poolOk = Boolean(workerPool?.active);
      const outboxOk = Boolean(outboxPublisher?.timer);
      const checks = {
        database: dbOk ? 'ok' : 'error',
        workerPool: poolOk ? 'ok' : 'error',
        outboxPublisher: outboxOk ? 'ok' : 'error'
      };
      const ready = dbOk && poolOk && outboxOk;

      return sendJson(res, ready ? 200 : 503, {
        status: ready ? 'ready' : 'not_ready',
        checks,
        inFlightJobs: workerPool?.inFlightJobs?.size || 0,
        timestamp: new Date().toISOString()
      });
    }

    if (reqPath === '/metrics') {
      setGauge('eos_worker_in_flight_jobs', {}, workerPool?.inFlightJobs?.size || 0);
      setGauge('eos_worker_uptime_seconds', {}, Math.round(process.uptime()));
      setGauge('eos_worker_memory_rss_bytes', {}, process.memoryUsage().rss);

      res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' });
      res.end(renderPrometheusMetrics());
      return undefined;
    }

    return sendJson(res, 404, { error: 'Not found' });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      const address = server.address();
      const boundPort = typeof address === 'object' && address ? address.port : port;
      logger.info({ host, port: boundPort }, 'Worker health/liveness server listening');
      resolve({
        server,
        port: boundPort,
        close: () => new Promise((closeResolve) => {
          server.close(() => closeResolve());
        })
      });
    });
  });
}

module.exports = { startHealthServer, probeDatabase };
