const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const Fastify = require('fastify');

const internalRoutes = require('../src/routes/v1/internal');

test('tenant admins can invite, list, and remove instructors while non-admins are blocked', async (t) => {
  const tenantId = randomUUID();
  const adminId = randomUUID();
  const nonAdminId = randomUUID();
  const users = new Map([
    [adminId, { id: adminId, email: 'admin@example.test', name: 'Admin', status: 'ACTIVE' }],
    [nonAdminId, { id: nonAdminId, email: 'inst@example.test', name: 'Existing Instructor', status: 'ACTIVE' }]
  ]);
  const staffRoles = new Map([
    [`${adminId}:ADMIN`, { userId: adminId, name: 'Admin', email: 'admin@example.test', status: 'ACTIVE', role: 'ADMIN' }]
  ]);
  const outbox = [];

  const services = {
    TokenService: {
      verifyToken: (token) => (token === 'admin' ? { userId: adminId } : token === 'inst' ? { userId: nonAdminId } : null),
      generateToken: (payload) => Buffer.from(JSON.stringify(payload)).toString('base64url')
    },
    TenantRepository: {
      findById: async (id) => (id === tenantId ? { id, name: 'Apex Academy' } : null)
    },
    UserRepository: {
      findByEmail: async (email) => [...users.values()].find((u) => u.email === email) || null,
      createStudentUser: async ({ email, name }) => {
        const created = { id: randomUUID(), email, name, status: 'PENDING_ACTIVATION' };
        users.set(created.id, created);
        return created;
      }
    },
    RoleAssignmentRepository: {
      findTenantsWithRolesForUser: async () => [{ tenantId }],
      hasPermission: async ({ userId, tenantId: tId, permissionKey }) =>
        tId === tenantId && userId === adminId && permissionKey === 'tenant.manage',
      listTenantStaff: async (tId) => (tId === tenantId ? [...staffRoles.values()] : []),
      assignRole: async ({ userId, tenantId: tId, roleName }) => {
        assert.equal(tId, tenantId);
        const u = users.get(userId);
        staffRoles.set(`${userId}:${roleName}`, {
          userId,
          name: u.name,
          email: u.email,
          status: u.status,
          role: roleName
        });
      },
      removeRole: async ({ userId, tenantId: tId, roleName }) => {
        assert.equal(tId, tenantId);
        return staffRoles.delete(`${userId}:${roleName}`);
      }
    },
    OutboxRepository: {
      create: async (event) => outbox.push(event)
    }
  };

  const app = Fastify();
  t.after(() => app.close());
  await app.register(internalRoutes, {
    prefix: '/api/v1/internal',
    container: { resolve: (name) => services[name] }
  });

  const call = (method, path, token, payload) => app.inject({
    method,
    url: `/api/v1/internal${path}`,
    headers: { authorization: `Bearer ${token}`, 'x-tenant-id': tenantId },
    ...(payload ? { payload } : {})
  });

  // Non-admin blocked
  assert.equal((await call('GET', '/team', 'inst')).statusCode, 403);
  assert.equal((await call('POST', '/team', 'inst', { email: 'new@example.test' })).statusCode, 403);

  // Admin invites new instructor
  const invite = await call('POST', '/team', 'admin', {
    name: 'Dr. Rao',
    email: 'rao@example.test',
    role: 'INSTRUCTOR'
  });
  assert.equal(invite.statusCode, 201);
  const invited = invite.json();
  assert.equal(invited.success, true);
  assert.equal(invited.data.role, 'INSTRUCTOR');
  assert.equal(invited.invitationQueued, true);
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].eventName, 'TeamMemberInvited');
  assert.ok(outbox[0].payload.activationUrl.startsWith('/activate?token='));

  // List shows admin + new instructor
  const listed = await call('GET', '/team', 'admin');
  assert.equal(listed.statusCode, 200);
  assert.equal(listed.json().data.length, 2);

  // Cannot remove self
  assert.equal((await call('DELETE', `/team/${adminId}`, 'admin')).statusCode, 400);

  // Can remove instructor
  const removed = await call('DELETE', `/team/${invited.data.userId}`, 'admin');
  assert.equal(removed.statusCode, 200);
  assert.equal((await call('GET', '/team', 'admin')).json().data.length, 1);
});
