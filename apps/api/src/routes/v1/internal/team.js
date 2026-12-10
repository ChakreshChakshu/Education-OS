const { randomBytes } = require('node:crypto');
const { learningDomain } = require('../../../bootstrap/domain-bridge');
const { authorize } = require('../../../middleware/authorize');
const { requireTenant, getUserId } = require('../../../middleware/tenantScope');

const { STUDENT_ACTIVATION_TYPE, activationPasswordHash } = learningDomain.application;
const STAFF_ROLES = new Set(['INSTRUCTOR', 'ADMIN']);

async function teamRoutes(fastify, options) {
  const container = options.container;

  fastify.get('/', { preHandler: authorize('tenant.manage') }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const roleRepo = container.resolve('RoleAssignmentRepository');
    const members = await roleRepo.listTenantStaff(request.tenantId);
    return { success: true, data: members };
  });

  fastify.post(
    '/',
    {
      preHandler: authorize('tenant.manage'),
      schema: {
        body: {
          type: 'object',
          required: ['email'],
          properties: {
            email: { type: 'string', format: 'email' },
            name: { type: 'string', maxLength: 120 },
            role: { type: 'string', enum: ['INSTRUCTOR', 'ADMIN'] }
          }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) return;
      const tenantId = request.tenantId;
      const email = request.body.email.trim().toLowerCase();
      const role = STAFF_ROLES.has(request.body.role) ? request.body.role : 'INSTRUCTOR';
      const requestedName = request.body.name?.trim();

      const userRepo = container.resolve('UserRepository');
      const roleRepo = container.resolve('RoleAssignmentRepository');
      const tokenService = container.resolve('TokenService');
      const tenantRepo = container.resolve('TenantRepository');

      let user = await userRepo.findByEmail(email);
      let activationToken = null;
      let userId = user?.id;
      let userName = user?.name;
      let userStatus = user?.status;

      if (!user) {
        const nonce = randomBytes(32).toString('hex');
        const created = await userRepo.createStudentUser({
          email,
          name: requestedName || email.split('@')[0],
          passwordHash: activationPasswordHash(nonce)
        });
        if (created) {
          userId = created.id;
          userName = created.name;
          userStatus = created.status || 'PENDING_ACTIVATION';
          activationToken = tokenService.generateToken(
            { userId, tenantId, email, type: STUDENT_ACTIVATION_TYPE, nonce },
            { expiresIn: '7d' }
          );
        } else {
          user = await userRepo.findByEmail(email);
          userId = user?.id;
          userName = user?.name;
          userStatus = user?.status;
        }
      }

      if (!userId) {
        return reply.code(400).send({ success: false, error: 'Could not provision team member.' });
      }

      await roleRepo.assignRole({ userId, tenantId, roleName: role });

      let invitationQueued = false;
      try {
        const tenant = await tenantRepo.findById(tenantId);
        await container.resolve('OutboxRepository').create({
          eventName: 'TeamMemberInvited',
          aggregateType: 'RoleAssignment',
          aggregateId: `${tenantId}:${userId}`,
          payload: {
            tenantId,
            tenantName: tenant?.name || 'EducationOS',
            userId,
            email,
            name: userName || requestedName || 'Instructor',
            role,
            activationUrl: activationToken ? `/activate?token=${encodeURIComponent(activationToken)}` : null
          }
        });
        invitationQueued = true;
      } catch (err) {
        request.log.warn({ err, tenantId, userId }, 'Failed to queue team invitation');
      }

      return reply.code(201).send({
        success: true,
        data: { userId, name: userName, email, status: userStatus, role },
        invitationQueued
      });
    }
  );

  fastify.delete(
    '/:userId',
    {
      preHandler: authorize('tenant.manage'),
      schema: {
        params: {
          type: 'object',
          required: ['userId'],
          properties: { userId: { type: 'string', format: 'uuid' } }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) return;
      const callerUserId = getUserId(request);
      const targetUserId = request.params.userId;

      if (targetUserId === callerUserId) {
        return reply.code(400).send({ success: false, error: 'You cannot remove your own access.' });
      }

      const roleRepo = container.resolve('RoleAssignmentRepository');
      const staff = await roleRepo.listTenantStaff(request.tenantId);
      const targetAdmin = staff.some((m) => m.userId === targetUserId && m.role === 'ADMIN');
      const adminCount = staff.filter((m) => m.role === 'ADMIN').length;
      if (targetAdmin && adminCount <= 1) {
        return reply.code(400).send({ success: false, error: 'Cannot remove the last institute admin.' });
      }

      const removedInstructor = await roleRepo.removeRole({
        userId: targetUserId,
        tenantId: request.tenantId,
        roleName: 'INSTRUCTOR'
      });
      const removedAdmin = await roleRepo.removeRole({
        userId: targetUserId,
        tenantId: request.tenantId,
        roleName: 'ADMIN'
      });

      if (!removedInstructor && !removedAdmin) {
        return reply.code(404).send({ success: false, error: 'Team member not found in this institute.' });
      }

      return { success: true };
    }
  );

  fastify.patch(
    '/:userId/status',
    {
      preHandler: authorize('user.suspend'),
      schema: {
        params: {
          type: 'object',
          required: ['userId'],
          properties: { userId: { type: 'string', format: 'uuid' } }
        },
        body: {
          type: 'object',
          required: ['status'],
          properties: { status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] } }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) return;
      const callerUserId = getUserId(request);
      const targetUserId = request.params.userId;
      const nextStatus = request.body.status;

      if (targetUserId === callerUserId && nextStatus === 'SUSPENDED') {
        return reply.code(400).send({ success: false, error: 'You cannot suspend your own account.' });
      }

      const db = container.resolve('DatabaseClient');
      const membership = await db.query(
        `SELECT 1 FROM role_assignments WHERE tenant_id = $1 AND user_id = $2 LIMIT 1`,
        [request.tenantId, targetUserId]
      );
      if (!membership.rows.length) {
        return reply.code(404).send({ success: false, error: 'User does not belong to this institute.' });
      }

      if (nextStatus === 'SUSPENDED') {
        const staff = await container.resolve('RoleAssignmentRepository').listTenantStaff(request.tenantId);
        const isTargetAdmin = staff.some((m) => m.userId === targetUserId && m.role === 'ADMIN');
        const activeAdmins = staff.filter((m) => m.role === 'ADMIN' && m.status === 'ACTIVE').length;
        if (isTargetAdmin && activeAdmins <= 1) {
          return reply.code(400).send({ success: false, error: 'Cannot suspend the last active institute admin.' });
        }
      }

      await db.query('UPDATE users SET status = $2, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL', [
        targetUserId,
        nextStatus
      ]);
      if (nextStatus === 'SUSPENDED') {
        await db.query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [
          targetUserId
        ]);
      }

      return { success: true, data: { userId: targetUserId, status: nextStatus } };
    }
  );
}

module.exports = teamRoutes;
