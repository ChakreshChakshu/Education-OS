const { AsyncLocalStorage } = require('node:async_hooks');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const Fastify = require('fastify');
const { PGlite } = require('@electric-sql/pglite');
const { Container } = require('../../src/bootstrap/container');
const { registerServices } = require('../../src/bootstrap/services');
const internal = require('../../src/routes/v1/internal');
const publicRoutes = require('../../src/routes/v1/public');
const uploads = require('../../src/routes/uploads');
const { verifyCsrf } = require('../../src/middleware/csrf');
const { infraDatabase, infraStorage } = require('../../src/bootstrap/domain-bridge');

async function buildPostgresApp(t) {
  const pg = new PGlite();
  const transactions = new AsyncLocalStorage();
  const wrap = (client) => ({
    async query(sql, params) {
      const result = await client.query(sql, params);
      return { ...result, rowCount: result.affectedRows || result.rows.length };
    }
  });
  const connection = wrap(pg);
  const databaseClient = {
    async connect() { return transactions.getStore() || connection; },
    async query(...args) { return (await this.connect()).query(...args); },
    async transaction(run) {
      const current = transactions.getStore();
      if (current) return run(current);
      return pg.transaction((active) => {
        const client = wrap(active);
        return transactions.run(client, () => run(client));
      });
    }
  };
  const uploadsRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'educationos-integration-'));
  const storage = new infraStorage.LocalStorageProvider({ uploadDir: uploadsRoot });
  const fileMetadata = new Map();
  const upload = storage.upload.bind(storage);
  storage.upload = async (key, buffer, contentType) => {
    const result = await upload(key, buffer);
    fileMetadata.set(key, { contentType, sizeBytes: buffer.length });
    return result;
  };
  storage.metadata = async (key) => fileMetadata.get(key) || null;
  storage.getSignedUrl = async (key) => `https://storage.example.test/${key}`;

  const app = Fastify({ bodyLimit: 1024 * 1024 });
  t.after(async () => {
    await app.close();
    await pg.close();
    await fs.rm(uploadsRoot, { recursive: true, force: true });
  });

  await infraDatabase.runMigrations(databaseClient);
  await infraDatabase.seedRbacDefaults(databaseClient);
  const container = new Container();
  registerServices(container, { databaseClient, signingSecret: randomBytes(32).toString('hex') });
  container.register('PrivateStorageProvider', () => storage);
  container.register('StorageProvider', () => storage);
  await app.register(require('@fastify/cookie'));
  app.addHook('onRequest', verifyCsrf);
  await app.register(uploads, { container, uploadsRoot });
  await app.register(internal, { prefix: '/api/v1/internal', container });
  await app.register(publicRoutes, { prefix: '/api/v1/public', container });
  return { app, container, databaseClient, storage };
}

module.exports = { buildPostgresApp };
