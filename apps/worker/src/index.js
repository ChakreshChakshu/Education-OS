const fs = require('fs');
const path = require('path');
const { createLogger } = require('@eos/infra-logger');
const { trackException } = require('@eos/infra-monitoring');
const { bootstrapWorker } = require('./bootstrap');
const { startScheduler } = require('./scheduler');
const { startHealthServer } = require('./health');
const { WorkerPool } = require('./workers');
const { OutboxPublisher } = require('./outbox');

require('dotenv').config();
require('dotenv').config({ path: path.resolve(__dirname, '../../api/.env') });
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env') });

const logger = createLogger({ service: 'eos-worker', component: 'main' });

function cleanupStaleScratchDirs() {
  const scratchDir = path.resolve('scratch');
  if (!fs.existsSync(scratchDir)) return;
  for (const entry of fs.readdirSync(scratchDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('transcode_')) {
      fs.rmSync(path.join(scratchDir, entry.name), { recursive: true, force: true });
    }
  }
}

async function main() {
  cleanupStaleScratchDirs();
  const { dbClient, outboxRepo, queueProvider } = await bootstrapWorker({
    logger: logger.child({ component: 'bootstrap' })
  });

  const scheduler = startScheduler(queueProvider, {
    logger: logger.child({ component: 'scheduler' })
  });

  const outboxPublisher = new OutboxPublisher(outboxRepo, queueProvider, {
    pollIntervalMs: 2000,
    batchSize: 10,
    logger: logger.child({ component: 'outbox-publisher' })
  });
  outboxPublisher.start();

  const workerPool = new WorkerPool(queueProvider, {
    dbClient,
    queues: ['default', 'video', 'email', 'billing'],
    concurrency: 4,
    pollIntervalMs: 1000,
    logger: logger.child({ component: 'worker-pool' })
  });
  workerPool.start();

  let shuttingDown = false;
  const healthServer = await startHealthServer({
    dbClient,
    workerPool,
    outboxPublisher,
    isShuttingDown: () => shuttingDown,
    logger: logger.child({ component: 'health' })
  });

  let shutdownPromise = null;
  const shutdown = (signal, exitCode = 0) => {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    logger.info({ signal, exitCode }, 'Shutdown signal received, stopping worker gracefully');

    const forceTimer = setTimeout(() => {
      logger.error({ signal }, 'Worker graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, Math.max((workerPool.drainTimeoutMs || 15_000) + 10_000, 25_000));
    if (typeof forceTimer.unref === 'function') forceTimer.unref();

    shutdownPromise = (async () => {
      try {
        scheduler.stop();
        outboxPublisher.stop();
        await workerPool.stop();
        await healthServer.close();
        await queueProvider.close();
        await dbClient.disconnect();
        clearTimeout(forceTimer);
        logger.info('Worker graceful shutdown complete');
        process.exit(exitCode);
      } catch (err) {
        clearTimeout(forceTimer);
        trackException(err, { component: 'main', phase: 'shutdown' });
        process.exit(1);
      }
    })();

    return shutdownPromise;
  };

  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    trackException(err, { component: 'main', event: 'unhandledRejection' });
  });
  process.on('uncaughtException', (err) => {
    trackException(err, { component: 'main', event: 'uncaughtException' });
    shutdown('uncaughtException', 1);
  });
}

main().catch((err) => {
  trackException(err, { component: 'main', phase: 'startup' });
  process.exit(1);
});
