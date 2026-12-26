const { authenticateJWT } = require('../../../middleware/auth');
const { isUuid, getUserId } = require('../../../middleware/tenantScope');
const { setAuthCookies, generateCsrfToken } = require('../../../middleware/authCookies');

async function adminRoutes(fastify, options) {
  const container = options.container;

  fastify.addHook('onRequest', async (request) => {
    request.container = container;
  });

  // Dedicated Platform Operator Login (completely separate from student/institute /login)
  fastify.post(
    '/login',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: {
            email: { type: 'string', format: 'email' },
            password: { type: 'string', minLength: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      const useCase = container.resolve('LoginUserUseCase');
      const result = await useCase.execute({
        ...request.body,
        userAgent: request.headers['user-agent'],
        ipAddress: request.ip
      });
      if (result.isFailure) {
        return reply.status(401).send({ success: false, error: result.error });
      }
      const data = result.getValue();
      const db = container.resolve('DatabaseClient');
      const { rows } = await db.query(
        `SELECT is_platform_admin, status FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [data.user.id]
      );
      if (!rows[0] || rows[0].status !== 'ACTIVE' || rows[0].is_platform_admin !== true) {
        return reply.status(403).send({ success: false, error: 'Platform operator access required.' });
      }
      const csrfToken = generateCsrfToken();
      setAuthCookies(reply, { accessToken: data.accessToken, refreshToken: data.refreshToken, csrfToken });
      return reply.status(200).send({
        success: true,
        user: { ...data.user, isPlatformAdmin: true },
        csrfToken
      });
    }
  );

  await fastify.register(async function protectedAdminRoutes(scoped) {
    scoped.addHook('onRequest', authenticateJWT);

    scoped.addHook('preHandler', async (request, reply) => {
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

    scoped.get('/overview', async () => {
    const db = container.resolve('DatabaseClient');
    const [tenants, users, courses, media, outbox, jobs, growthTrend, topTenants, queueCounts] = await Promise.all([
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
      db.query(`SELECT COUNT(*)::int AS failed_jobs FROM jobs WHERE status IN ('FAILED', 'DEAD_LETTER')`),
      db.query(
        `WITH days AS (
           SELECT generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day')::date AS day
         )
         SELECT to_char(d.day, 'Mon DD') AS label,
                (SELECT COUNT(*)::int FROM users u WHERE u.deleted_at IS NULL AND u.created_at::date = d.day) AS users,
                (SELECT COUNT(*)::int FROM tenants t WHERE t.deleted_at IS NULL AND t.created_at::date = d.day) AS tenants
         FROM days d
         ORDER BY d.day ASC`
      ),
      db.query(
        `SELECT t.name, t.slug,
                (SELECT COUNT(*)::int FROM courses c WHERE c.tenant_id = t.id AND c.deleted_at IS NULL) AS courses,
                (SELECT COUNT(DISTINCT e.student_user_id)::int FROM enrollments e WHERE e.tenant_id = t.id AND e.status = 'ACTIVE') AS students
         FROM tenants t
         WHERE t.deleted_at IS NULL
         ORDER BY students DESC, courses DESC
         LIMIT 6`
      ),
      db.query(
        `SELECT status, COUNT(*)::int AS count FROM (
           SELECT status FROM outbox_events
           UNION ALL
           SELECT status FROM jobs
         ) q
         GROUP BY status`
      )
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
        growthTrend: growthTrend.rows.map((r) => ({
          label: r.label,
          users: r.users || 0,
          tenants: r.tenants || 0
        })),
        topTenants: topTenants.rows.map((r) => ({
          name: r.slug || r.name,
          Courses: r.courses || 0,
          Students: r.students || 0
        })),
        queueBreakdown: queueCounts.rows.map((r) => ({
          status: r.status,
          count: r.count || 0
        })),
        integrations: {
          r2Configured: Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_PRIVATE_BUCKET_NAME),
          resendConfigured: Boolean(process.env.RESEND_API_KEY),
          googleCalendarConfigured: Boolean(process.env.GOOGLE_CALENDAR_CLIENT_ID && process.env.GOOGLE_CALENDAR_CLIENT_SECRET)
        }
      }
    };
  });

  scoped.get('/tenants', async () => {
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT t.id, t.name, t.slug, t.status, t.created_at,
              (SELECT COUNT(*)::int FROM courses c WHERE c.tenant_id = t.id AND c.deleted_at IS NULL) AS course_count,
              (SELECT COUNT(DISTINCT e.student_user_id)::int FROM enrollments e WHERE e.tenant_id = t.id AND e.status = 'ACTIVE') AS student_count,
              (SELECT COUNT(DISTINCT ra.user_id)::int
               FROM role_assignments ra
               JOIN roles r ON r.id = ra.role_id
               WHERE ra.tenant_id = t.id AND ra.status = 'ACTIVE' AND r.name IN ('ADMIN', 'INSTRUCTOR')) AS staff_count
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

  scoped.patch(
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

  scoped.get(
    '/users',
    {
      schema: {
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: {
            q: { type: 'string', maxLength: 120 }
          }
        }
      }
    },
    async (request) => {
    const db = container.resolve('DatabaseClient');
    const q = typeof request.query?.q === 'string' ? request.query.q.trim().toLowerCase() : '';
    const { rows } = await db.query(
      `SELECT u.id, u.name, u.email, u.status, u.is_platform_admin, u.created_at,
              (SELECT COUNT(DISTINCT ra.tenant_id)::int FROM role_assignments ra WHERE ra.user_id = u.id AND ra.status = 'ACTIVE') AS tenant_count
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

  scoped.post(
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

  scoped.get('/jobs', async () => {
    const db = container.resolve('DatabaseClient');
    const [outbox, jobs] = await Promise.all([
      db.query(
        `SELECT id, event_name, aggregate_type, status, attempts, last_error, created_at, processed_at
         FROM outbox_events
         ORDER BY CASE WHEN status = 'FAILED' THEN 0 ELSE 1 END, created_at DESC
         LIMIT 50`
      ),
      db.query(
        `SELECT id, queue_name, job_name, status, attempts, max_attempts, last_error, created_at, available_at
         FROM jobs
         ORDER BY CASE WHEN status IN ('FAILED', 'DEAD_LETTER') THEN 0 ELSE 1 END, created_at DESC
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
          attempts: r.attempts || 0,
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

  scoped.post(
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
            `UPDATE jobs SET status = 'PENDING', attempts = 0, last_error = NULL, available_at = NOW(), failed_at = NULL
             WHERE id = $1 AND status IN ('FAILED', 'DEAD_LETTER')`,
            [request.params.id]
          )
        : await db.query(
            `UPDATE outbox_events SET status = 'PENDING', attempts = 0, last_error = NULL, processed_at = NULL
             WHERE id = $1 AND status = 'FAILED'`,
            [request.params.id]
          );

      if (!res.rowCount) {
        return reply.code(400).send({ success: false, error: 'Failed item not found or already queued.' });
      }
      return { success: true };
    }
  );
  });
}

module.exports = adminRoutes;
