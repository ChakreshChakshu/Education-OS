const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes, randomUUID } = require('node:crypto');
const Fastify = require('fastify');
const middie = require('@fastify/middie');
const cookie = require('@fastify/cookie');
const { PGlite } = require('@electric-sql/pglite');

const { verifyCsrf } = require('../src/middleware/csrf');
const { createExpressLimiter } = require('../src/middleware/rateLimiters');
const mediaRoutes = require('../src/routes/v1/internal/media');
const adminRoutes = require('../src/routes/v1/admin');
const academicsRoutes = require('../src/routes/v1/internal/academics');
const internalRoutes = require('../src/routes/v1/internal');
const healthRoutes = require('../src/routes/health');
const { Container } = require('../src/bootstrap/container');
const { registerProviders } = require('../src/bootstrap/providers');
const { registerServices } = require('../src/bootstrap/services');
const { infraDatabase } = require('../src/bootstrap/domain-bridge');

test('express-rate-limit through @fastify/middie enforces max requests and returns 429 JSON', async (t) => {
  const app = Fastify();
  t.after(() => app.close());

  await app.register(middie);
  app.use(
    '/limited',
    createExpressLimiter({ windowMs: 60_000, max: 2, message: 'Slow down!' })
  );
  app.get('/limited', async () => ({ ok: true }));

  assert.equal((await app.inject({ method: 'GET', url: '/limited' })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/limited' })).statusCode, 200);

  const blocked = await app.inject({ method: 'GET', url: '/limited' });
  assert.equal(blocked.statusCode, 429);
  assert.deepEqual(blocked.json(), { success: false, error: 'Slow down!' });
});

test('verifyCsrf rejects missing, different-length, and mismatched tokens and allows matching tokens', async (t) => {
  const app = Fastify();
  t.after(() => app.close());
  await app.register(cookie);
  app.addHook('onRequest', verifyCsrf);
  app.post('/mutate', async () => ({ ok: true }));

  const validToken = 'a'.repeat(32);
  const authCookie = `access_token=jwt; csrf_token=${validToken}`;

  assert.equal((await app.inject({ method: 'POST', url: '/mutate', headers: { cookie: authCookie } })).statusCode, 403);
  assert.equal((await app.inject({
    method: 'POST',
    url: '/mutate',
    headers: { cookie: authCookie, 'x-csrf-token': 'short' }
  })).statusCode, 403);
  assert.equal((await app.inject({
    method: 'POST',
    url: '/mutate',
    headers: { cookie: authCookie, 'x-csrf-token': 'b'.repeat(32) }
  })).statusCode, 403);

  const allowed = await app.inject({
    method: 'POST',
    url: '/mutate',
    headers: { cookie: authCookie, 'x-csrf-token': validToken }
  });
  assert.equal(allowed.statusCode, 200);
});

test('DrizzlePasswordResetTokenRepository enforces single-use consumption in PostgreSQL', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: (sql, params) => pg.query(sql, params),
    transaction: (work) => pg.transaction((client) => work({ query: (s, p) => client.query(s, p) }))
  };

  await infraDatabase.runMigrations(db);
  const userId = randomUUID();
  await db.query(
    `INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4)`,
    [userId, 'reset-test@example.test', 'hash', 'Reset User']
  );

  const repo = new infraDatabase.DrizzlePasswordResetTokenRepository(db);
  const hash1 = createHash('sha256').update(randomBytes(16)).digest('hex');
  const hash2 = createHash('sha256').update(randomBytes(16)).digest('hex');
  const expiresAt = new Date(Date.now() + 3600_000);

  await repo.create({ userId, tokenHash: hash1, expiresAt });
  await repo.create({ userId, tokenHash: hash2, expiresAt });

  // Creating a newer token invalidates earlier unused ones
  assert.equal(await repo.findActiveByTokenHash(hash1), null);
  assert.equal((await repo.findActiveByTokenHash(hash2))?.userId, userId);

  const firstConsume = await repo.consumeByTokenHash(hash2);
  assert.equal(firstConsume?.userId, userId);
  assert.equal(await repo.consumeByTokenHash(hash2), null);
});

test('media routes enforce 10 MiB Base64 cap and schema validation', async (t) => {
  const prevBypass = process.env.ALLOW_DEV_AUTH_BYPASS;
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_DEV_AUTH_BYPASS = 'true';
  t.after(() => {
    process.env.NODE_ENV = prevEnv;
    if (prevBypass === undefined) delete process.env.ALLOW_DEV_AUTH_BYPASS;
    else process.env.ALLOW_DEV_AUTH_BYPASS = prevBypass;
  });

  const app = Fastify();
  t.after(() => app.close());
  const container = { resolve: () => ({}) };
  await app.register(mediaRoutes, { prefix: '/media', container });

  const headers = { 'x-tenant-id': randomUUID() };

  // Missing required body fields rejected by schema
  const badUpload = await app.inject({ method: 'POST', url: '/media/upload', headers, payload: { filename: 'a.png' } });
  assert.equal(badUpload.statusCode, 400);

  // Oversized (> 10 MiB) Base64 body rejected with 413
  const oversizedPayload = {
    filename: 'large.png',
    mimeType: 'image/png',
    fileData: 'A'.repeat(10 * 1024 * 1024 + 1024)
  };
  const tooLarge = await app.inject({ method: 'POST', url: '/media/upload', headers, payload: oversizedPayload });
  assert.equal(tooLarge.statusCode, 413);

  // Invalid UUID params rejected by schema
  assert.equal((await app.inject({ method: 'GET', url: '/media/status/not-a-uuid', headers })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/media/not-a-uuid/retry', headers })).statusCode, 400);
  assert.equal((await app.inject({ method: 'DELETE', url: '/media/not-a-uuid', headers })).statusCode, 400);
  assert.equal((await app.inject({
    method: 'POST',
    url: '/media/confirm',
    headers,
    payload: { mediaAssetId: 'not-a-uuid' }
  })).statusCode, 400);
});

test('admin jobs SQL matches real PostgreSQL schema and /admin/login bypasses CSRF', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: async (sql, params) => {
      const res = await pg.query(sql, params);
      return { ...res, rowCount: res.affectedRows || res.rows.length };
    },
    transaction: (work) => pg.transaction((client) => work({
      query: async (s, p) => {
        const r = await client.query(s, p);
        return { ...r, rowCount: r.affectedRows || r.rows.length };
      }
    }))
  };

  await infraDatabase.runMigrations(db);
  const operatorId = randomUUID();
  const jobId = randomUUID();
  const outboxId = randomUUID();
  await db.query(
    `INSERT INTO users (id, email, password_hash, name, is_platform_admin, status)
     VALUES ($1, 'op@example.test', 'hash', 'Operator', true, 'ACTIVE')`,
    [operatorId]
  );
  await db.query(
    `INSERT INTO jobs (id, job_name, queue_name, payload, status, attempts, max_attempts, last_error)
     VALUES ($1, 'video.transcode', 'video', '{}'::jsonb, 'DEAD_LETTER', 5, 5, 'dead error')`,
    [jobId]
  );
  await db.query(
    `INSERT INTO outbox_events (id, event_name, aggregate_type, aggregate_id, payload, status, attempts, last_error)
     VALUES ($1, 'MediaUploaded', 'MediaAsset', $2, '{}'::jsonb, 'FAILED', 3, 'outbox error')`,
    [outboxId, randomUUID()]
  );

  const services = {
    DatabaseClient: db,
    TokenService: { verifyToken: (token) => (token === 'op' ? { userId: operatorId } : null) },
    LoginUserUseCase: { execute: async () => ({ isFailure: true, error: 'Bad credentials' }) }
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(cookie);
  app.addHook('onRequest', verifyCsrf);
  await app.register(adminRoutes, { prefix: '/api/v1/admin', container: { resolve: (k) => services[k] } });

  // /admin/login with existing auth cookie should not fail CSRF (returns 401 from login use case, not 403)
  const loginRes = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/login',
    headers: { cookie: 'access_token=old-cookie' },
    payload: { email: 'op@example.test', password: 'wrong' }
  });
  assert.equal(loginRes.statusCode, 401);

  const jobsRes = await app.inject({
    method: 'GET',
    url: '/api/v1/admin/jobs',
    headers: { authorization: 'Bearer op' }
  });
  assert.equal(jobsRes.statusCode, 200);
  const body = jobsRes.json();
  assert.equal(body.data.jobs[0].status, 'DEAD_LETTER');
  assert.equal(body.data.outbox[0].status, 'FAILED');

  const retryJob = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/jobs/${jobId}/retry`,
    headers: { authorization: 'Bearer op' },
    payload: { kind: 'job' }
  });
  assert.equal(retryJob.statusCode, 200);

  const retryOutbox = await app.inject({
    method: 'POST',
    url: `/api/v1/admin/jobs/${outboxId}/retry`,
    headers: { authorization: 'Bearer op' },
    payload: { kind: 'outbox' }
  });
  assert.equal(retryOutbox.statusCode, 200);
});

test('academics module mutations validate body schema and check course.organizationId', async (t) => {
  const prevBypass = process.env.ALLOW_DEV_AUTH_BYPASS;
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_DEV_AUTH_BYPASS = 'false';
  t.after(() => {
    process.env.NODE_ENV = prevEnv;
    if (prevBypass === undefined) delete process.env.ALLOW_DEV_AUTH_BYPASS;
    else process.env.ALLOW_DEV_AUTH_BYPASS = prevBypass;
  });

  const tenantId = randomUUID();
  const courseOrgId = randomUUID();
  const courseId = randomUUID();
  const userId = randomUUID();
  const checkedOrgs = [];

  const services = {
    CourseRepository: { findById: async () => ({ id: courseId, tenantId, organizationId: courseOrgId }) },
    LessonModuleRepository: { save: async (m) => m },
    RoleAssignmentRepository: {
      hasPermission: async ({ organizationId }) => {
        checkedOrgs.push(organizationId);
        return organizationId === courseOrgId;
      }
    }
  };

  const app = Fastify();
  t.after(() => app.close());
  const container = { resolve: (k) => services[k] };
  app.addHook('onRequest', async (req) => {
    req.container = container;
    req.user = { userId };
    req.tenantId = tenantId;
  });
  services.RoleAssignmentRepository = {
    hasPermission: async ({ organizationId }) => {
      checkedOrgs.push(organizationId);
      return organizationId === null || organizationId === courseOrgId;
    }
  };
  await app.register(academicsRoutes, { prefix: '/academics', container });

  // Invalid contentType blocked by schema before handler runs
  const badSchema = await app.inject({
    method: 'POST',
    url: `/academics/courses/${courseId}/modules`,
    payload: { title: 'Lesson 1', contentType: 'INVALID_TYPE' }
  });
  assert.equal(badSchema.statusCode, 400);

  // Organization check uses course.organizationId
  const okRes = await app.inject({
    method: 'POST',
    url: `/academics/courses/${courseId}/modules`,
    payload: { title: 'Lesson 1', contentType: 'VIDEO' }
  });
  assert.equal(okRes.statusCode, 201);
  assert.ok(checkedOrgs.includes(courseOrgId));
});

test('suspending a member in Tenant A does not affect their access or sessions in Tenant B', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const db = {
    query: async (sql, params) => {
      const res = await pg.query(sql, params);
      return { ...res, rowCount: res.affectedRows || res.rows.length };
    },
    connect: async () => db,
    transaction: (work) => pg.transaction((client) => work({
      query: async (s, p) => {
        const r = await client.query(s, p);
        return { ...r, rowCount: r.affectedRows || r.rows.length };
      }
    }))
  };

  await infraDatabase.runMigrations(db);
  await infraDatabase.seedRbacDefaults(db);

  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const adminA = randomUUID();
  const instructorId = randomUUID();

  await db.query(
    `INSERT INTO tenants (id, name, slug, status) VALUES ($1, 'Tenant A', 'tenant-a', 'ACTIVE'), ($2, 'Tenant B', 'tenant-b', 'ACTIVE')`,
    [tenantA, tenantB]
  );
  await db.query(
    `INSERT INTO users (id, email, password_hash, name, status) VALUES
      ($1, 'admin-a@example.test', 'hash', 'Admin A', 'ACTIVE'),
      ($2, 'shared@example.test', 'hash', 'Shared Instructor', 'ACTIVE')`,
    [adminA, instructorId]
  );

  const roleRepo = new infraDatabase.DrizzleRoleAssignmentRepository(db);
  await roleRepo.assignRole({ userId: adminA, tenantId: tenantA, roleName: 'ADMIN' });
  await roleRepo.assignRole({ userId: instructorId, tenantId: tenantA, roleName: 'INSTRUCTOR' });
  await roleRepo.assignRole({ userId: instructorId, tenantId: tenantB, roleName: 'INSTRUCTOR' });

  const sessionId = randomUUID();
  await db.query(
    `INSERT INTO user_sessions (id, user_id, refresh_token_hash, expires_at)
     VALUES ($1, $2, $3, NOW() + interval '1 day')`,
    [sessionId, instructorId, 'hash-shared-session']
  );

  const services = {
    DatabaseClient: db,
    RoleAssignmentRepository: roleRepo,
    TokenService: { verifyToken: (tok) => ({ userId: tok === 'adminA' ? adminA : instructorId }) }
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(internalRoutes, { prefix: '/api/v1/internal', container: { resolve: (k) => services[k] } });

  const suspendRes = await app.inject({
    method: 'PATCH',
    url: `/api/v1/internal/team/${instructorId}/status`,
    headers: { authorization: 'Bearer adminA', 'x-tenant-id': tenantA },
    payload: { status: 'SUSPENDED' }
  });
  assert.equal(suspendRes.statusCode, 200);

  // Blocked in Tenant A
  assert.equal(await roleRepo.hasPermission({ userId: instructorId, tenantId: tenantA, permissionKey: 'course.read' }), false);
  // Still active in Tenant B
  assert.equal(await roleRepo.hasPermission({ userId: instructorId, tenantId: tenantB, permissionKey: 'course.read' }), true);
  const tenants = await roleRepo.findTenantsWithRolesForUser(instructorId);
  assert.deepEqual(tenants.map((entry) => entry.tenantId), [tenantB]);

  // Global user record and session remain active
  const { rows: [userRow] } = await db.query('SELECT status FROM users WHERE id = $1', [instructorId]);
  assert.equal(userRow.status, 'ACTIVE');
  const { rows: [sessionRow] } = await db.query('SELECT revoked_at FROM user_sessions WHERE id = $1', [sessionId]);
  assert.equal(sessionRow.revoked_at, null);

  // Reactivating in Tenant A restores Tenant A access
  const reactivateRes = await app.inject({
    method: 'PATCH',
    url: `/api/v1/internal/team/${instructorId}/status`,
    headers: { authorization: 'Bearer adminA', 'x-tenant-id': tenantA },
    payload: { status: 'ACTIVE' }
  });
  assert.equal(reactivateRes.statusCode, 200);
  assert.equal(await roleRepo.hasPermission({ userId: instructorId, tenantId: tenantA, permissionKey: 'course.read' }), true);
});

test('/ready probe checks DB and storage, returns 503 when shutting down, and storage bootstrap is not duplicated', async (t) => {
  let dbHealthy = true;
  let shuttingDown = false;
  const mockContainer = {
    resolve: (name) => {
      if (name === 'DatabaseClient') {
        return { query: async () => { if (!dbHealthy) throw new Error('DB down'); return { rows: [{ '?column?': 1 }] }; } };
      }
      if (name === 'StorageProvider' || name === 'PrivateStorageProvider') {
        return { client: {} };
      }
      throw new Error(`Unexpected resolve: ${name}`);
    }
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(healthRoutes, { container: mockContainer, isShuttingDown: () => shuttingDown });

  assert.equal((await app.inject({ method: 'GET', url: '/health' })).statusCode, 200);
  const readyOk = await app.inject({ method: 'GET', url: '/ready' });
  assert.equal(readyOk.statusCode, 200);
  assert.equal(readyOk.json().status, 'ready');

  dbHealthy = false;
  const readyFail = await app.inject({ method: 'GET', url: '/ready' });
  assert.equal(readyFail.statusCode, 503);
  assert.equal(readyFail.json().checks.database, 'error');

  dbHealthy = true;
  shuttingDown = true;
  const readyDrain = await app.inject({ method: 'GET', url: '/ready' });
  assert.equal(readyDrain.statusCode, 503);
  assert.equal(readyDrain.json().status, 'shutting_down');

  // Unified storage bootstrap: registerServices preserves providers registered by registerProviders
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  t.after(() => { process.env.NODE_ENV = prevEnv; });
  const c = new Container();
  registerProviders(c);
  const initialPublic = c.resolve('StorageProvider');
  const initialPrivate = c.resolve('PrivateStorageProvider');
  registerServices(c, { databaseClient: { query: async () => ({ rows: [] }) }, signingSecret: 'test-secret' });
  assert.equal(c.resolve('StorageProvider'), initialPublic);
  assert.equal(c.resolve('PrivateStorageProvider'), initialPrivate);
});
