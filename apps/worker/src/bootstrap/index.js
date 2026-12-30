const path = require('path');
const dotenv = require('dotenv');
const { DatabaseClient, DrizzleOutboxRepository } = require('@eos/infra-database');
const { PostgresQueueProvider } = require('@eos/infra-queue');
const { createLogger } = require('@eos/infra-logger');

async function bootstrapWorker(options = {}) {
  const logger = options.logger || createLogger({ service: 'eos-worker', component: 'bootstrap' });

  dotenv.config();
  dotenv.config({ path: path.resolve(__dirname, '../../../../apps/api/.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });

  logger.info('Background worker environment initialized');

  const dbClient = new DatabaseClient();
  await dbClient.connect();

  const outboxRepo = new DrizzleOutboxRepository(dbClient);
  const queueProvider = new PostgresQueueProvider(dbClient);

  return {
    dbClient,
    outboxRepo,
    queueProvider,
    logger
  };
}

module.exports = { bootstrapWorker };
