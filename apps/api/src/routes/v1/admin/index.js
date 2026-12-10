const { authenticateJWT } = require('../../../middleware/auth');
const { isUuid, getUserId } = require('../../../middleware/tenantScope');

async function adminRoutes(fastify, options) {
  const container = options.container;

  fastify.addHook('onRequest', async (request) => {
    request.container = container;
  });

  fastify.addHook('onRequest', authenticateJWT);

  fastify.addHook('preHandler', async (request, reply) => {
    const userId = getUserId(request);
    if (!isUuid(userId)) {
      return reply.code(403).send({ success: false, error: 'Platform administrator access required.' });
    }
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT is_platform_admin, status FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [userId]
    );
    const caller = rows[0];
    if (!caller || caller.status !== 'ACTIVE' || caller.is_platform_admin !== true) {
      return reply.code(403).send({ success: false, error: 'Platform administrator access required.' });
    }
  });

  fastify.get('/overview', async () => {
    const db = container.resolve('DatabaseClient');
    const [tenants, users, courses, media, outbox, jobs] = await Promise.all([
      db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
                COUNT(*) FILTER (WHERE status = 'SUSPENDED')::int AS suspended
         FROM tenants WHERE deleted_at IS NULL`
      ),
      db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
                COUNT(*) FILTER (WHERE status = 'PENDING_ACTIVATION')::int AS pending
         FROM users WHERE deleted_at IS NULL`
      ),
      db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status IN ('PUBLISHED', 'ACTIVE'))::int AS published
         FROM courses WHERE deleted_at IS NULL`
      ),
      db.query(
        `SELECT COUNT(*)::int AS total_assets,
                COALESCE(SUM(size_bytes), 0)::bigint AS total_bytes,
                COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_assets
         FROM media_assets WHERE deleted_at IS NULL`
      ),
      db.query(`SELECT COUNT(*)::int AS failed_outbox FROM outbox_events WHERE status = 'FAILED'`),
      db.query(`SELECT COUNT(*)::int AS failed_jobs FROM jobs WHERE status = 'FAILED'`)
    ]);

    return {
      success: true,
      data: {
        tenants: tenants.rows[0] || { total: 0, active: 0, suspended: 0 },
        users: users.rows[0] || { total: 0, active: 0, pending: 0 },
        courses: courses.rows[0] || { total: 0, published: 0 },
        media: {
          totalAssets: media.rows[0]?.total_assets || 0,
          totalBytes: Number(media.rows[0]?.total_bytes || 0),
          failedAssets: media.rows[0]?.failed_assets || 0
        },
        queues: {
          failedOutbox: outbox.rows[0]?.failed_outbox || 0,
          failedJobs: jobs.rows[0]?.failed_jobs || 0
        },
        integrations: {
          r2Configured: Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_PRIVATE_BUCKET_NAME),
          resendConfigured: Boolean(process.env.RESEND_API_KEY),
          googleCalendarConfigured: Boolean(process.env.GOOGLE_CALENDAR_CLIENT_ID && process.env.GOOGLE_CALENDAR_CLIENT_SECRET)
        }
      }
    };
  });

  fastify.get('/tenants', async () => {
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT t.id, t.name, t.slug, t.status, t.created_at,
              (SELECT COUNT(*)::int FROM courses c WHERE c.tenant_id = t.id AND c.deleted_at IS NULL) AS course_count,
              (SELECT COUNT(DISTINCT e.student_user_id)::int FROM enrollments e WHERE e.tenant_id = t.id AND e.status = 'ACTIVE') AS student_count,
              (SELECT COUNT(DISTINCT ra.user_id)::int
               FROM role_assignments ra
               JOIN roles r ON r.id = ra.role_id
               WHERE ra.tenant_id = t.id AND r.name IN ('ADMIN', 'INSTRUCTOR')) AS staff_count
       FROM tenants t
       WHERE t.deleted_at IS NULL
       ORDER BY t.created_at DESC`
    );
    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        status: r.status,
        courseCount: r.course_count || 0,
        studentCount: r.student_count || 0,
        staffCount: r.staff_count || 0,
        createdAt: r.created_at
      }))
    };
  });

  fastify.patch(
    '/tenants/:id/status',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } },
        body: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['ACTIVE', 'SUSPENDED'] } } }
      }
    },
    async (request, reply) => {
      const db = container.resolve('DatabaseClient');
      const { rows } = await db.query(
        `UPDATE tenants SET status = $2, updated_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, name, slug, status`,
        [request.params.id, request.body.status]
      );
      if (!rows.length) return reply.code(404).send({ success: false, error: 'Tenant not found.' });
      return { success: true, data: rows[0] };
    }
  );

  fastify.get('/users', async (request) => {
    const db = container.resolve('DatabaseClient');
    const q = typeof request.query?.q === 'string' ? request.query.q.trim().toLowerCase() : '';
    const { rows } = await db.query(
      `SELECT u.id, u.name, u.email, u.status, u.is_platform_admin, u.created_at,
              (SELECT COUNT(DISTINCT ra.tenant_id)::int FROM role_assignments ra WHERE ra.user_id = u.id) AS tenant_count
       FROM users u
       WHERE u.deleted_at IS NULL
         AND ($1 = '' OR strpos(lower(concat_ws(' ', u.name, u.email)), $1) > 0)
       ORDER BY u.created_at DESC
       LIMIT 100`,
      [q]
    );
    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        status: r.status,
        isPlatformAdmin: Boolean(r.is_platform_admin),
        tenantCount: r.tenant_count || 0,
        createdAt: r.created_at
      }))
    };
  });

  fastify.post(
    '/users/:id/revoke-sessions',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } }
      }
    },
    async (request) => {
      const db = container.resolve('DatabaseClient');
      const res = await db.query(
        `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [request.params.id]
      );
      return { success: true, revokedCount: res.rowCount || 0 };
    }
  );

  fastify.get('/jobs', async () => {
    const db = container.resolve('DatabaseClient');
    const [outbox, jobs] = await Promise.all([
      db.query(
        `SELECT id, event_name, aggregate_type, status, retry_count, last_error, created_at, processed_at
         FROM outbox_events
         ORDER BY CASE WHEN status = 'FAILED' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 50`
      ),
      db.query(
        `SELECT id, queue_name, job_name, status, attempts, max_attempts, last_error, created_at, updated_at
         FROM jobs
         ORDER BY CASE WHEN status = 'FAILED' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 50`
      )
    ]);

    return {
      success: true,
      data: {
        outbox: outbox.rows.map((r) => ({
          id: r.id,
          kind: 'outbox',
          name: r.event_name,
          aggregateType: r.aggregate_type,
          status: r.status,
          attempts: r.retry_count || 0,
          lastError: r.last_error || null,
          createdAt: r.created_at
        })),
        jobs: jobs.rows.map((r) => ({
          id: r.id,
          kind: 'job',
          name: r.job_name,
          queueName: r.queue_name,
          status: r.status,
          attempts: r.attempts || 0,
          maxAttempts: r.max_attempts || 3,
          lastError: r.last_error || null,
          createdAt: r.created_at
        }))
      }
    };
  });

  fastify.post(
    '/jobs/:id/retry',
    {
      schema: {
        params: { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } },
        body: { type: 'object', properties: { kind: { type: 'string', enum: ['outbox', 'job'] } } }
      }
    },
    async (request, reply) => {
      const db = container.resolve('DatabaseClient');
      const kind = request.body?.kind === 'job' ? 'job' : 'outbox';
      const res = kind === 'job'
        ? await db.query(
            `UPDATE jobs SET status = 'PENDING', attempts = 0, last_error = NULL, run_at = NOW(), updated_at = NOW()
             WHERE id = $1 AND status = 'FAILED'`,
            [request.params.id]
          )
        : await db.query(
            `UPDATE outbox_events SET status = 'PENDING', retry_count = 0, last_error = NULL, processed_at = NULL
             WHERE id = $1 AND status = 'FAILED'`,
            [request.params.id]
          );

      if (!res.rowCount) {
        return reply.code(400).send({ success: false, error: 'Failed item not found or already queued.' });
      }
      return { success: true };
    }
  );
}

module.exports = adminRoutes;
