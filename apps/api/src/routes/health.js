async function checkDatabaseWithTimeout(dbClient, timeoutMs = 3000) {
  let timer;
  try {
    await Promise.race([
      dbClient.query('SELECT 1'),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Database readiness probe timed out')), timeoutMs);
        timer.unref?.();
      })
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function checkStorageReady(container) {
  try {
    const publicStorage = container.resolve('StorageProvider');
    const privateStorage = container.resolve('PrivateStorageProvider');
    if (process.env.NODE_ENV === 'production') {
      if (!publicStorage?.client || !privateStorage?.client) return false;
    }
    return Boolean(publicStorage && privateStorage);
  } catch {
    return false;
  }
}

async function healthRoutes(fastify, { container, isShuttingDown = () => false } = {}) {
  fastify.get('/health', async () => {
    return { status: 'ok', timestamp: new Date() };
  });

  fastify.get('/ready', async (_request, reply) => {
    if (isShuttingDown()) {
      return reply.code(503).send({
        status: 'shutting_down',
        checks: { database: 'draining', storage: 'draining' },
        timestamp: new Date()
      });
    }

    const dbClient = container.resolve('DatabaseClient');
    const [dbOk, storageOk] = await Promise.all([
      checkDatabaseWithTimeout(dbClient),
      Promise.resolve(checkStorageReady(container))
    ]);

    const checks = {
      database: dbOk ? 'ok' : 'error',
      storage: storageOk ? 'ok' : 'error'
    };

    if (!dbOk || !storageOk) {
      return reply.code(503).send({ status: 'not_ready', checks, timestamp: new Date() });
    }

    return reply.code(200).send({ status: 'ready', checks, timestamp: new Date() });
  });
}

module.exports = healthRoutes;
