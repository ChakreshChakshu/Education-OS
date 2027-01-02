const { tenantSettingsSchema } = require('../tenantSettings');
const academicsRoutes = require('./academics');
const learningRoutes = require('./learning');
const mediaRoutes = require('./media');
const usersRoutes = require('./users');
const teamRoutes = require('./team');
const announcementsRoutes = require('./announcements');
const notificationsRoutes = require('./notifications');
const { authenticateJWT } = require('../../../middleware/auth');
const { authorize } = require('../../../middleware/authorize');
const {
  resolveTenantScope,
  requireTenant,
  isDevAuthBypassEnabled
} = require('../../../middleware/tenantScope');

async function internalRoutes(fastify, options) {
  const container = options.container;

  fastify.addHook('onRequest', async (request, reply) => {
    request.container = container;
  });

  fastify.addHook('onRequest', authenticateJWT);

  // Raw x-tenant-id is only a hint; it is validated against actual memberships.
  fastify.addHook('preHandler', resolveTenantScope);

  await fastify.register(academicsRoutes, { prefix: '/academics', container });
  await fastify.register(learningRoutes, { prefix: '/learning', container });
  await fastify.register(mediaRoutes, { prefix: '/media', container });
  await fastify.register(usersRoutes, { prefix: '/users', container });
  await fastify.register(teamRoutes, { prefix: '/team', container });
  await fastify.register(announcementsRoutes, { prefix: '/announcements', container });
  await fastify.register(notificationsRoutes, { prefix: '/notifications', container });

  fastify.get('/health', async (request, reply) => {
    const healthService = container.resolve('HealthService');
    return healthService.getHealth();
  });

  fastify.get('/me', async (request, reply) => {
    const userId = request.user.userId || request.user.sub;
    const [user, tenants] = await Promise.all([
      container.resolve('UserRepository').findById(userId),
      container.resolve('RoleAssignmentRepository').findTenantsWithRolesForUser(userId)
    ]);
    if (user?.status !== 'ACTIVE') {
      return reply.code(401).send({ success: false, error: 'An active account is required.' });
    }
    let isPlatformAdmin = false;
    try {
      const db = container.resolve('DatabaseClient');
      if (db?.query) {
        const { rows } = await db.query('SELECT is_platform_admin FROM users WHERE id = $1 LIMIT 1', [userId]);
        isPlatformAdmin = Boolean(rows[0]?.is_platform_admin);
      }
    } catch {
      isPlatformAdmin = false;
    }
    return {
      success: true,
      user: { id: user.id, userId: user.id, email: user.email.value || user.email, name: user.name, status: user.status, isPlatformAdmin },
      tenants
    };
  });

  fastify.get('/tenants/current', async (request, reply) => {
    if (!requireTenant(request, reply)) {
      return;
    }

    const tenantRepo = container.resolve('TenantRepository');
    const tenant = await tenantRepo.findById(request.tenantId);

    if (!tenant) {
      return reply.status(404).send({ success: false, error: 'Tenant not found' });
    }

    return {
      success: true,
      data: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug ? tenant.slug.value : '',
        status: tenant.status,
        settingsJson: tenant.settingsJson || {},
        updatedAt: tenant.updatedAt
      }
    };
  });

  fastify.route({
    method: ['PATCH', 'PUT'],
    url: '/tenants/current/settings',
    preHandler: authorize('tenant.manage'),
    schema: {
      body: {
        type: 'object',
        properties: {
          tenantId: { type: 'string', format: 'uuid' },
          name: { type: 'string', minLength: 1 },
          settingsJson: tenantSettingsSchema
        }
      }
    },
    handler: async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }

      if (request.body.tenantId && request.body.tenantId !== request.tenantId) {
        return reply.status(409).send({
          success: false,
          error: 'Settings target does not match the authorized workspace.'
        });
      }

      const useCase = container.resolve('UpdateTenantSettingsUseCase');
      const result = await useCase.execute({
        tenantId: request.tenantId,
        name: request.body.name,
        settingsJson: request.body.settingsJson
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(200).send({
        success: true,
        data: result.getValue()
      });
    }
  });

  fastify.get('/tenants/current/activity', { preHandler: authorize('tenant.manage') }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT id, event_name, aggregate_type, aggregate_id, status, retry_count, last_error, created_at, processed_at
       FROM outbox_events
       WHERE payload->>'tenantId' = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [request.tenantId]
    );
    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        eventName: r.event_name,
        aggregateType: r.aggregate_type,
        aggregateId: r.aggregate_id,
        status: r.status,
        retryCount: r.retry_count || 0,
        lastError: r.last_error || null,
        createdAt: r.created_at,
        processedAt: r.processed_at
      }))
    };
  });

  fastify.post(
    '/tenants',
    {
      schema: {
        body: {
          type: 'object',
          required: ['name', 'slug'],
          properties: {
            name: { type: 'string', minLength: 1 },
            slug: { type: 'string', minLength: 3, maxLength: 63 },
            orgName: { type: 'string' },
            orgCode: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
      const useCase = container.resolve('CreateTenantUseCase');

      const callerUserId = request.user?.userId || request.user?.sub;
      const ownerUserId =
        (isDevAuthBypassEnabled() && request.body.ownerUserId) || callerUserId;

      if (!ownerUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized: no authenticated user' });
      }

      const result = await useCase.execute({ ...request.body, ownerUserId });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(201).send({
        success: true,
        data: result.getValue()
      });
    }
  );
}

module.exports = internalRoutes;

