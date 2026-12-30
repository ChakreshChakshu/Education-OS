const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

let PGlite;
try {
  ({ PGlite } = require('@electric-sql/pglite'));
} catch {
  ({ PGlite } = require('../../../../apps/api/node_modules/@electric-sql/pglite'));
}

const {
  DatabaseClient,
  runMigrations,
  seedDatabase,
  seedRbacDefaults,
  DrizzleCourseRepository
} = require('../src');

test('DatabaseClient guards concurrent connect() calls and retries transient query errors', async () => {
  const client = new DatabaseClient({ connectionString: 'postgres://unused', queryRetries: 1 });
  let connectCount = 0;
  const fakePool = {
    query: async () => {
      if (connectCount === 1) {
        connectCount += 1;
        const err = new Error('Connection terminated unexpectedly');
        err.code = 'ECONNRESET';
        throw err;
      }
      return { rows: [{ ok: 1 }] };
    }
  };

  client._connectInternal = async () => {
    connectCount += 1;
    await new Promise((r) => setTimeout(r, 15));
    client.pool = fakePool;
    client.db = fakePool;
    client.connected = true;
    return fakePool;
  };

  const [db1, db2] = await Promise.all([client.connect(), client.connect()]);
  assert.equal(db1, db2);
  assert.equal(connectCount, 1);

  const res = await client.query('SELECT 1');
  assert.deepEqual(res.rows, [{ ok: 1 }]);
  assert.equal(connectCount, 2);
});

test('seedDatabase and DrizzleCourseRepository fail fast in production', async (t) => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => { process.env.NODE_ENV = prev; });

  await assert.rejects(() => seedDatabase({}), /Refusing to execute sample seedDatabase/);
  assert.throws(() => new DrizzleCourseRepository(), /Database instance is required in production/);
});

test('seedRbacDefaults uses dbClient.query when Drizzle wrapper lacks query() and throws if no executor exists', async () => {
  await assert.rejects(
    () => seedRbacDefaults({ connect: async () => ({}) }),
    /PostgreSQL query executor is required/
  );

  const queries = [];
  await seedRbacDefaults({
    connect: async () => ({ select: () => {} }),
    query: async (sql, _params) => {
      queries.push(sql);
      if (sql.startsWith('SELECT id FROM')) {
        return { rows: [{ id: randomUUID() }] };
      }
      return { rows: [], rowCount: 1 };
    }
  });
  assert.ok(queries.length > 10);
});

test('Migration 0010 upgrades media_assets.size_bytes to BIGINT for >2GB files', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: (s, p) => pg.query(s, p),
    transaction: (fn) => pg.transaction((c) => fn({ query: (s, p) => c.query(s, p) }))
  };
  await runMigrations(db);

  const tenantId = randomUUID();
  const assetId = randomUUID();
  await db.query(`INSERT INTO tenants (id, name, slug) VALUES ($1, 'BigOrg', $2)`, [tenantId, `big-${Date.now()}`]);
  const fiveGb = 5_368_709_120;
  await db.query(
    `INSERT INTO media_assets (id, tenant_id, filename, mime_type, size_bytes, storage_key)
     VALUES ($1, $2, 'lecture.mp4', 'video/mp4', $3, 'private/lecture.mp4')`,
    [assetId, tenantId, fiveGb]
  );

  const { rows } = await db.query('SELECT size_bytes FROM media_assets WHERE id = $1', [assetId]);
  assert.equal(Number(rows[0].size_bytes), fiveGb);
});
