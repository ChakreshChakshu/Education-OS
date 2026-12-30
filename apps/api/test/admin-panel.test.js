const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const Fastify = require('fastify');

const internalRoutes = require('../src/routes/v1/internal');
const adminRoutes = require('../src/routes/v1/admin');

test('platform admin routes reject tenant admins and allow verified platform operators', async (t) => {
  const operatorId = randomUUID();
  const tenantAdminId = randomUUID();
  const tenantId = randomUUID();
  let tenantStatus = 'ACTIVE';

  const db = {
    query: async (sql, params) => {
      if (sql.includes('SELECT is_platform_admin, status FROM users')) {
        const id = params[0];
        if (id === operatorId) return { rows: [{ is_platform_admin: true, status: 'ACTIVE' }] };
        if (id === tenantAdminId) return { rows: [{ is_platform_admin: false, status: 'ACTIVE' }] };
        return { rows: [] };
      }
      if (sql.includes('UPDATE tenants SET status = $2')) {
        tenantStatus = params[1];
        return { rows: [{ id: tenantId, name: 'Test', slug: 'test', status: tenantStatus }] };
      }
      if (sql.includes('FROM tenants WHERE deleted_at IS NULL')) {
        return { rows: [{ total: 1, active: 1, suspended: 0 }] };
      }
      if (sql.includes('FROM users WHERE deleted_at IS NULL')) {
        return { rows: [{ total: 2, active: 2, pending: 0 }] };
      }
      if (sql.includes('FROM courses WHERE deleted_at IS NULL')) {
        return { rows: [{ total: 1, published: 1 }] };
      }
      if (sql.includes('FROM media_assets WHERE deleted_at IS NULL')) {
        return { rows: [{ total_assets: 0, total_bytes: 0, failed_assets: 0 }] };
      }
      if (sql.includes('FROM outbox_events WHERE status')) {
        return { rows: [{ failed_outbox: 0 }] };
      }
      if (sql.includes('FROM jobs WHERE status')) {
        return { rows: [{ failed_jobs: 0 }] };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const services = {
    TokenService: {
      verifyToken: (token) => (token === 'op' ? { userId: operatorId } : token === 'ta' ? { userId: tenantAdminId } : null)
    },
    DatabaseClient: db
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(adminRoutes, {
    prefix: '/api/v1/admin',
    container: { resolve: (name) => services[name] }
  });

  // Tenant admin blocked
  assert.equal((await app.inject({
    method: 'GET', url: '/api/v1/admin/overview', headers: { authorization: 'Bearer ta' }
  })).statusCode, 403);

  // Platform operator allowed
  const overview = await app.inject({
    method: 'GET', url: '/api/v1/admin/overview', headers: { authorization: 'Bearer op' }
  });
  assert.equal(overview.statusCode, 200);
  assert.equal(overview.json().data.tenants.total, 1);

  const suspend = await app.inject({
    method: 'PATCH',
    url: `/api/v1/admin/tenants/${tenantId}/status`,
    headers: { authorization: 'Bearer op' },
    payload: { status: 'SUSPENDED' }
  });
  assert.equal(suspend.statusCode, 200);
  assert.equal(tenantStatus, 'SUSPENDED');
});

test('institute analytics and live-classes routes enforce tenant permissions', async (t) => {
  const tenantId = randomUUID();
  const adminId = randomUUID();
  const studentId = randomUUID();

  const services = {
    TokenService: {
      verifyToken: (token) => (token === 'admin' ? { userId: adminId } : token === 'student' ? { userId: studentId } : null)
    },
    RoleAssignmentRepository: {
      findTenantsWithRolesForUser: async () => [{ tenantId }],
      hasPermission: async ({ userId, tenantId: tId, permissionKey }) =>
        tId === tenantId && userId === adminId && ['tenant.manage', 'lesson.publish'].includes(permissionKey)
    },
    DatabaseClient: {
      query: async (sql) => {
        if (sql.includes('total_courses')) {
          return { rows: [{ total_courses: 2, published_courses: 1, active_enrollments: 4, completed_enrollments: 1, avg_progress: 50 }] };
        }
        if (sql.includes('total_submissions')) return { rows: [{ total_submissions: 2, passed_submissions: 1 }] };
        if (sql.includes('pending_grading')) return { rows: [{ pending_grading: 3 }] };
        if (sql.includes('upcoming_live_classes')) return { rows: [{ upcoming_live_classes: 1 }] };
        return { rows: [] };
      }
    }
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(internalRoutes, {
    prefix: '/api/v1/internal',
    container: { resolve: (name) => services[name] }
  });

  // Student blocked
  assert.equal((await app.inject({
    method: 'GET', url: '/api/v1/internal/academics/analytics',
    headers: { authorization: 'Bearer student', 'x-tenant-id': tenantId }
  })).statusCode, 403);

  // Admin allowed
  const res = await app.inject({
    method: 'GET', url: '/api/v1/internal/academics/analytics',
    headers: { authorization: 'Bearer admin', 'x-tenant-id': tenantId }
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().data.summary.quizPassRate, 50);
  assert.equal(res.json().data.summary.pendingGrading, 3);
});

test('POST /api/v1/admin/login admits only active platform admins', async (t) => {
  const operatorId = randomUUID();
  const regularId = randomUUID();

  const services = {
    TokenService: { verifyToken: () => null },
    LoginUserUseCase: {
      execute: async ({ email }) => ({
        isFailure: false,
        getValue: () => ({
          accessToken: `acc-${email}`,
          refreshToken: `ref-${email}`,
          user: { id: email === 'op@example.test' ? operatorId : regularId, email }
        })
      })
    },
    DatabaseClient: {
      query: async (sql, params) => {
        if (sql.includes('SELECT is_platform_admin, status FROM users')) {
          return {
            rows: [{ is_platform_admin: params[0] === operatorId, status: 'ACTIVE' }]
          };
        }
        return { rows: [] };
      }
    }
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(require('@fastify/cookie'));
  await app.register(adminRoutes, {
    prefix: '/api/v1/admin',
    container: { resolve: (name) => services[name] }
  });

  const denied = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/login',
    payload: { email: 'user@example.test', password: 'secret' }
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.headers['set-cookie'], undefined);

  const allowed = await app.inject({
    method: 'POST',
    url: '/api/v1/admin/login',
    payload: { email: 'op@example.test', password: 'secret' }
  });
  assert.equal(allowed.statusCode, 200);
  assert.equal(allowed.json().user.isPlatformAdmin, true);
  assert.ok(allowed.headers['set-cookie']);
});
