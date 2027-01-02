const { randomUUID } = require('node:crypto');
const { getUserId, requireTenant, isDevAuthBypassEnabled } = require('../../../middleware/tenantScope');

const uuid = { type: 'string', format: 'uuid' };
const SCOPE_VALUES = ['TENANT', 'COURSE', 'BATCH'];
const PRIORITY_VALUES = ['NORMAL', 'IMPORTANT', 'URGENT'];
const STATUS_VALUES = ['DRAFT', 'PUBLISHED'];

const idParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: uuid }
};

const listQuerySchema = {
  type: 'object',
  properties: {
    scope: { type: 'string', enum: SCOPE_VALUES },
    courseId: uuid,
    batchId: uuid,
    status: { type: 'string', enum: [...STATUS_VALUES, 'ARCHIVED'] },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
    cursor: { type: 'string', maxLength: 512 }
  }
};

const createBodySchema = {
  type: 'object',
  required: ['title', 'body', 'scope'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 255 },
    body: { type: 'string', minLength: 1, maxLength: 20000 },
    scope: { type: 'string', enum: SCOPE_VALUES },
    priority: { type: 'string', enum: PRIORITY_VALUES },
    courseId: { anyOf: [uuid, { type: 'null' }] },
    batchId: { anyOf: [uuid, { type: 'null' }] },
    isPinned: { type: 'boolean' },
    sendEmail: { type: 'boolean' },
    status: { type: 'string', enum: STATUS_VALUES }
  }
};

const updateBodySchema = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 255 },
    body: { type: 'string', minLength: 1, maxLength: 20000 },
    priority: { type: 'string', enum: PRIORITY_VALUES },
    isPinned: { type: 'boolean' },
    sendEmail: { type: 'boolean' }
  }
};

const SELECT_ANNOUNCEMENT = `
  SELECT
    a.id, a.tenant_id, a.scope, a.course_id, a.batch_id,
    a.title, a.body, a.priority, a.is_pinned, a.send_email,
    a.status, a.author_user_id, a.author_role,
    a.published_at, a.created_at, a.updated_at,
    c.title AS course_title, c.code AS course_code,
    c.organization_id AS course_organization_id,
    b.name AS batch_name,
    u.name AS author_name
  FROM announcements a
  LEFT JOIN courses c ON c.id = a.course_id AND c.deleted_at IS NULL
  LEFT JOIN batches b ON b.id = a.batch_id AND b.deleted_at IS NULL
  JOIN users u ON u.id = a.author_user_id
`;

function fail(reply, status, error) {
  return reply.code(status).send({ success: false, error });
}

function serialize(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    scope: row.scope,
    courseId: row.course_id || null,
    courseTitle: row.course_title || null,
    courseCode: row.course_code || null,
    batchId: row.batch_id || null,
    batchName: row.batch_name || null,
    title: row.title,
    body: row.body,
    priority: row.priority,
    isPinned: Boolean(row.is_pinned),
    sendEmail: Boolean(row.send_email),
    status: row.status,
    authorUserId: row.author_user_id,
    authorName: row.author_name || 'Staff Member',
    authorRole: row.author_role,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null
  };
}

function encodeCursor(row) {
  const sortTs = new Date(row.published_at || row.created_at).toISOString();
  return Buffer.from(JSON.stringify({ p: Boolean(row.is_pinned), t: sortTs, id: row.id })).toString('base64url');
}

function decodeCursor(raw) {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      typeof parsed?.p !== 'boolean' ||
      typeof parsed?.t !== 'string' ||
      Number.isNaN(Date.parse(parsed.t)) ||
      typeof parsed?.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.id)
    ) {
      return null;
    }
    return { pinned: parsed.p, sortTs: new Date(parsed.t).toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

async function hasTenantWidePermission(db, userId, tenantId, permissionKey) {
  if (isDevAuthBypassEnabled()) return true;
  if (!userId || !tenantId) return false;
  const { rows } = await db.query(
    `SELECT 1
     FROM role_assignments ra
     JOIN role_permissions rp ON rp.role_id = ra.role_id
     JOIN permissions p ON p.id = rp.permission_id
     JOIN tenants t ON t.id = ra.tenant_id AND t.deleted_at IS NULL AND t.status = 'ACTIVE'
     JOIN users u ON u.id = ra.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
     WHERE ra.user_id = $1
       AND ra.tenant_id = $2
       AND ra.status = 'ACTIVE'
       AND ra.organization_id IS NULL
       AND p.key = $3
     LIMIT 1`,
    [userId, tenantId, permissionKey]
  );
  return rows.length > 0;
}

async function getPublishOrgIds(db, userId, tenantId) {
  if (isDevAuthBypassEnabled()) return { tenantWide: true, orgIds: [] };
  if (!userId || !tenantId) return { tenantWide: false, orgIds: [] };
  const { rows } = await db.query(
    `SELECT DISTINCT ra.organization_id
     FROM role_assignments ra
     JOIN role_permissions rp ON rp.role_id = ra.role_id
     JOIN permissions p ON p.id = rp.permission_id
     JOIN tenants t ON t.id = ra.tenant_id AND t.deleted_at IS NULL AND t.status = 'ACTIVE'
     JOIN users u ON u.id = ra.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
     WHERE ra.user_id = $1
       AND ra.tenant_id = $2
       AND ra.status = 'ACTIVE'
       AND p.key = 'lesson.publish'`,
    [userId, tenantId]
  );
  const tenantWide = rows.some((r) => r.organization_id === null);
  const orgIds = rows.map((r) => r.organization_id).filter(Boolean);
  return { tenantWide, orgIds };
}

async function canPublishOnCourse(container, userId, course) {
  if (isDevAuthBypassEnabled()) return true;
  if (!userId || !course) return false;
  return container.resolve('RoleAssignmentRepository').hasPermission({
    userId,
    tenantId: course.tenant_id,
    organizationId: course.organization_id || null,
    permissionKey: 'lesson.publish'
  });
}

async function fetchJoinedById(db, id, tenantId) {
  const { rows } = await db.query(
    `${SELECT_ANNOUNCEMENT} WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL LIMIT 1`,
    [id, tenantId]
  );
  return rows[0] || null;
}

async function fanOutOnPublish(client, container, announcement) {
  const bodyPreview = announcement.body.length > 140
    ? `${announcement.body.slice(0, 140)}...`
    : announcement.body;

  const href =
    (announcement.scope === 'COURSE' || announcement.scope === 'BATCH') && announcement.course_id
      ? `/dashboard/courses/${announcement.course_id}?tab=announcements`
      : '/dashboard/announcements';

  const dataJson = {
    announcementId: announcement.id,
    courseId: announcement.course_id || null,
    batchId: announcement.batch_id || null,
    priority: announcement.priority,
    scope: announcement.scope,
    href
  };

  // Synchronous in-app notifications so the bell updates immediately after publish.
  await client.query(
    `INSERT INTO notifications (
       id, tenant_id, user_id, announcement_id, type, category, title, body, data_json
     )
     SELECT
       gen_random_uuid(), $1, recipients.user_id, $2,
       'ANNOUNCEMENT_PUBLISHED', 'ANNOUNCEMENT', $3, $4, $5::jsonb
     FROM (
       SELECT DISTINCT ra.user_id
       FROM role_assignments ra
       JOIN users u ON u.id = ra.user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       WHERE $6::varchar = 'TENANT'
         AND ra.tenant_id = $1::uuid
         AND ra.status = 'ACTIVE'
         AND ra.user_id <> $7::uuid
       UNION
       SELECT DISTINCT e.student_user_id AS user_id
       FROM enrollments e
       JOIN users u ON u.id = e.student_user_id AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
       WHERE $6::varchar IN ('COURSE', 'BATCH')
         AND e.tenant_id = $1::uuid
         AND e.course_id = $8::uuid
         AND ($6::varchar = 'COURSE' OR e.batch_id = $9::uuid)
         AND e.status = 'ACTIVE'
     ) AS recipients
     ON CONFLICT (user_id, announcement_id) WHERE announcement_id IS NOT NULL DO NOTHING`,
    [
      announcement.tenant_id,
      announcement.id,
      announcement.title,
      bodyPreview,
      JSON.stringify(dataJson),
      announcement.scope,
      announcement.author_user_id,
      announcement.course_id || null,
      announcement.batch_id || null
    ]
  );

  // Queue outbox event for future worker-based email delivery.
  if (announcement.send_email) {
    await container.resolve('OutboxRepository').create(
      {
        eventName: 'AnnouncementPublished',
        aggregateType: 'Announcement',
        aggregateId: announcement.id,
        payload: {
          tenantId: announcement.tenant_id,
          announcementId: announcement.id,
          scope: announcement.scope,
          courseId: announcement.course_id || null,
          batchId: announcement.batch_id || null,
          title: announcement.title,
          body: announcement.body,
          priority: announcement.priority,
          authorUserId: announcement.author_user_id,
          publishedAt: announcement.published_at
            ? new Date(announcement.published_at).toISOString()
            : new Date().toISOString()
        }
      },
      client
    );
  }
}

async function announcementsRoutes(fastify, { container }) {
  const db = () => container.resolve('DatabaseClient');

  fastify.addHook('preHandler', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!requireTenant(request, reply)) return;
  });

  fastify.get('/', { schema: { querystring: listQuerySchema } }, async (request, reply) => {
    const userId = getUserId(request);
    const tenantId = request.tenantId;
    const { scope, courseId, batchId, status, limit: rawLimit, cursor: rawCursor } = request.query || {};
    const limit = Math.min(Math.max(rawLimit || 50, 1), 100);

    let cursor = null;
    if (rawCursor) {
      cursor = decodeCursor(rawCursor);
      if (!cursor) return fail(reply, 400, 'Invalid pagination cursor.');
    }

    const database = db();
    const isTenantAdmin = await hasTenantWidePermission(database, userId, tenantId, 'tenant.manage');
    const publishAccess = isTenantAdmin
      ? { tenantWide: true, orgIds: [] }
      : await getPublishOrgIds(database, userId, tenantId);

    const params = [tenantId];
    const where = ['a.tenant_id = $1', 'a.deleted_at IS NULL'];

    if (!isTenantAdmin) {
      if (!userId) return fail(reply, 401, 'Unauthorized.');
      params.push(userId);
      const userParam = `$${params.length}`;

      if (publishAccess.tenantWide) {
        where.push(`(a.status = 'PUBLISHED' OR (a.status = 'DRAFT' AND a.author_user_id = ${userParam}))`);
      } else if (publishAccess.orgIds.length > 0) {
        params.push(publishAccess.orgIds);
        const orgParam = `$${params.length}`;
        where.push(`(
          (a.status = 'DRAFT' AND a.author_user_id = ${userParam})
          OR (
            a.status = 'PUBLISHED' AND (
              a.scope = 'TENANT'
              OR c.organization_id = ANY(${orgParam}::uuid[])
              OR (a.scope = 'COURSE' AND EXISTS (
                SELECT 1 FROM enrollments e
                WHERE e.tenant_id = $1 AND e.student_user_id = ${userParam}
                  AND e.course_id = a.course_id AND e.status = 'ACTIVE'
              ))
              OR (a.scope = 'BATCH' AND EXISTS (
                SELECT 1 FROM enrollments e
                WHERE e.tenant_id = $1 AND e.student_user_id = ${userParam}
                  AND e.course_id = a.course_id AND e.batch_id = a.batch_id AND e.status = 'ACTIVE'
              ))
            )
          )
        )`);
      } else {
        where.push(`a.status = 'PUBLISHED'`);
        where.push(`(
          a.scope = 'TENANT'
          OR (a.scope = 'COURSE' AND EXISTS (
            SELECT 1 FROM enrollments e
            WHERE e.tenant_id = $1 AND e.student_user_id = ${userParam}
              AND e.course_id = a.course_id AND e.status = 'ACTIVE'
          ))
          OR (a.scope = 'BATCH' AND EXISTS (
            SELECT 1 FROM enrollments e
            WHERE e.tenant_id = $1 AND e.student_user_id = ${userParam}
              AND e.course_id = a.course_id AND e.batch_id = a.batch_id AND e.status = 'ACTIVE'
          ))
        )`);
      }
    }

    if (scope) {
      params.push(scope);
      where.push(`a.scope = $${params.length}`);
    }
    if (courseId) {
      params.push(courseId);
      where.push(`a.course_id = $${params.length}`);
    }
    if (batchId) {
      params.push(batchId);
      where.push(`a.batch_id = $${params.length}`);
    }
    if (status) {
      params.push(status);
      where.push(`a.status = $${params.length}`);
    }
    if (cursor) {
      params.push(cursor.pinned, cursor.sortTs, cursor.id);
      const pIdx = params.length - 2;
      const tIdx = params.length - 1;
      const idIdx = params.length;
      where.push(`(
        (a.is_pinned < $${pIdx}::boolean)
        OR (a.is_pinned = $${pIdx}::boolean AND COALESCE(a.published_at, a.created_at) < $${tIdx}::timestamptz)
        OR (a.is_pinned = $${pIdx}::boolean AND COALESCE(a.published_at, a.created_at) = $${tIdx}::timestamptz AND a.id < $${idIdx}::uuid)
      )`);
    }

    params.push(limit + 1);
    const limitParam = `$${params.length}`;

    const { rows } = await database.query(
      `${SELECT_ANNOUNCEMENT}
       WHERE ${where.join(' AND ')}
       ORDER BY a.is_pinned DESC, COALESCE(a.published_at, a.created_at) DESC, a.id DESC
       LIMIT ${limitParam}`,
      params
    );

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const nextCursor = hasMore ? encodeCursor(page[page.length - 1]) : null;

    return {
      success: true,
      data: page.map(serialize),
      ...(nextCursor ? { nextCursor } : {})
    };
  });

  fastify.post('/', { schema: { body: createBodySchema } }, async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const tenantId = request.tenantId;
    const title = request.body.title.trim();
    const body = request.body.body.trim();
    if (!title || !body) {
      return fail(reply, 400, 'Title and message body are required.');
    }

    const scope = request.body.scope;
    const priority = request.body.priority || 'NORMAL';
    const isPinned = Boolean(request.body.isPinned);
    const sendEmail = Boolean(request.body.sendEmail);
    const status = request.body.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';

    const database = db();
    const isTenantAdmin = await hasTenantWidePermission(database, userId, tenantId, 'tenant.manage');

    let courseId = null;
    let batchId = null;

    if (scope === 'TENANT') {
      if (!isTenantAdmin) {
        return fail(reply, 403, 'Forbidden: only tenant administrators can post campus-wide announcements.');
      }
    } else {
      if (!request.body.courseId) {
        return fail(reply, 400, 'A target course is required for course and batch announcements.');
      }
      const { rows: courseRows } = await database.query(
        `SELECT id, tenant_id, organization_id
         FROM courses
         WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL
         LIMIT 1`,
        [request.body.courseId, tenantId]
      );
      const course = courseRows[0];
      if (!course) {
        return fail(reply, 404, 'Course not found in this tenant.');
      }
      const allowed = isTenantAdmin || (await canPublishOnCourse(container, userId, course));
      if (!allowed) {
        return fail(reply, 403, 'Forbidden: you do not have permission to post announcements for this course.');
      }
      courseId = course.id;

      if (scope === 'BATCH') {
        if (!request.body.batchId) {
          return fail(reply, 400, 'A target batch cohort is required for batch announcements.');
        }
        const { rows: batchRows } = await database.query(
          `SELECT id FROM batches
           WHERE id = $1 AND course_id = $2 AND deleted_at IS NULL
           LIMIT 1`,
          [request.body.batchId, courseId]
        );
        if (!batchRows.length) {
          return fail(reply, 404, 'Batch not found for the selected course.');
        }
        batchId = batchRows[0].id;
      }
    }

    const authorRole = isTenantAdmin ? 'ADMIN' : 'INSTRUCTOR';
    const id = randomUUID();

    await database.transaction(async (client) => {
      const { rows } = await client.query(
        `INSERT INTO announcements (
           id, tenant_id, scope, course_id, batch_id,
           title, body, priority, is_pinned, send_email,
           status, author_user_id, author_role, published_at
         )
         VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11::varchar, $12, $13, CASE WHEN $11::varchar = 'PUBLISHED' THEN NOW() ELSE NULL END
         )
         RETURNING *`,
        [id, tenantId, scope, courseId, batchId, title, body, priority, isPinned, sendEmail, status, userId, authorRole]
      );
      const created = rows[0];
      if (status === 'PUBLISHED') {
        await fanOutOnPublish(client, container, created);
      }
    });

    const joined = await fetchJoinedById(database, id, tenantId);
    return reply.code(201).send({ success: true, data: serialize(joined) });
  });

  async function canManageExisting(database, userId, tenantId, row) {
    const isTenantAdmin = await hasTenantWidePermission(database, userId, tenantId, 'tenant.manage');
    if (isTenantAdmin) return { allowed: true, isTenantAdmin: true };
    if (row.scope === 'TENANT') return { allowed: false, isTenantAdmin: false };
    if (row.author_user_id !== userId) return { allowed: false, isTenantAdmin: false };
    const allowed = await canPublishOnCourse(container, userId, {
      tenant_id: row.tenant_id,
      organization_id: row.course_organization_id || null
    });
    return { allowed, isTenantAdmin: false };
  }

  fastify.patch('/:id', { schema: { params: idParamsSchema, body: updateBodySchema } }, async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const tenantId = request.tenantId;
    const id = request.params.id;
    const database = db();

    const sets = [];
    const params = [id, tenantId];

    if (request.body.title !== undefined) {
      const trimmed = request.body.title.trim();
      if (!trimmed) return fail(reply, 400, 'Title cannot be empty.');
      params.push(trimmed);
      sets.push(`title = $${params.length}`);
    }
    if (request.body.body !== undefined) {
      const trimmed = request.body.body.trim();
      if (!trimmed) return fail(reply, 400, 'Message body cannot be empty.');
      params.push(trimmed);
      sets.push(`body = $${params.length}`);
    }
    if (request.body.priority !== undefined) {
      params.push(request.body.priority);
      sets.push(`priority = $${params.length}`);
    }
    if (request.body.isPinned !== undefined) {
      params.push(Boolean(request.body.isPinned));
      sets.push(`is_pinned = $${params.length}`);
    }
    if (request.body.sendEmail !== undefined) {
      params.push(Boolean(request.body.sendEmail));
      sets.push(`send_email = $${params.length}`);
    }

    if (sets.length === 0) {
      return fail(reply, 400, 'Provide at least one field to update.');
    }

    const result = await database.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT a.*, c.organization_id AS course_organization_id
         FROM announcements a
         LEFT JOIN courses c ON c.id = a.course_id
         WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL
         FOR UPDATE OF a`,
        [id, tenantId]
      );
      const existing = rows[0];
      if (!existing) return { error: [404, 'Announcement not found.'] };

      const access = await canManageExisting(client, userId, tenantId, existing);
      if (!access.allowed) {
        return { error: [403, 'Forbidden: you do not have permission to edit this announcement.'] };
      }

      sets.push('updated_at = NOW()');
      await client.query(
        `UPDATE announcements SET ${sets.join(', ')} WHERE id = $1 AND tenant_id = $2`,
        params
      );
      return { ok: true };
    });

    if (result.error) return fail(reply, result.error[0], result.error[1]);

    const joined = await fetchJoinedById(database, id, tenantId);
    return reply.code(200).send({ success: true, data: serialize(joined) });
  });

  fastify.post('/:id/publish', { schema: { params: idParamsSchema } }, async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const tenantId = request.tenantId;
    const id = request.params.id;
    const database = db();

    const result = await database.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT a.*, c.organization_id AS course_organization_id
         FROM announcements a
         LEFT JOIN courses c ON c.id = a.course_id
         WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL
         FOR UPDATE OF a`,
        [id, tenantId]
      );
      const existing = rows[0];
      if (!existing) return { error: [404, 'Announcement not found.'] };

      const access = await canManageExisting(client, userId, tenantId, existing);
      if (!access.allowed) {
        return { error: [403, 'Forbidden: you do not have permission to publish this announcement.'] };
      }

      if (existing.status === 'PUBLISHED') {
        return { ok: true, alreadyPublished: true };
      }
      if (existing.status !== 'DRAFT') {
        return { error: [409, `Cannot publish an announcement in '${existing.status}' status.`] };
      }

      const { rows: updatedRows } = await client.query(
        `UPDATE announcements
         SET status = 'PUBLISHED', published_at = NOW(), updated_at = NOW()
         WHERE id = $1 AND tenant_id = $2 AND status = 'DRAFT' AND deleted_at IS NULL
         RETURNING *`,
        [id, tenantId]
      );
      if (updatedRows[0]) {
        await fanOutOnPublish(client, container, updatedRows[0]);
      }
      return { ok: true, alreadyPublished: false };
    });

    if (result.error) return fail(reply, result.error[0], result.error[1]);

    const joined = await fetchJoinedById(database, id, tenantId);
    return reply.code(200).send({ success: true, data: serialize(joined) });
  });

  fastify.delete('/:id', { schema: { params: idParamsSchema } }, async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const tenantId = request.tenantId;
    const id = request.params.id;
    const database = db();

    const result = await database.transaction(async (client) => {
      const { rows } = await client.query(
        `SELECT a.*, c.organization_id AS course_organization_id
         FROM announcements a
         LEFT JOIN courses c ON c.id = a.course_id
         WHERE a.id = $1 AND a.tenant_id = $2 AND a.deleted_at IS NULL
         FOR UPDATE OF a`,
        [id, tenantId]
      );
      const existing = rows[0];
      if (!existing) return { error: [404, 'Announcement not found.'] };

      const access = await canManageExisting(client, userId, tenantId, existing);
      if (!access.allowed) {
        return { error: [403, 'Forbidden: you do not have permission to delete this announcement.'] };
      }

      await client.query(
        `UPDATE announcements SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1 AND tenant_id = $2`,
        [id, tenantId]
      );
      await client.query(
        `DELETE FROM notifications WHERE tenant_id = $1 AND announcement_id = $2`,
        [tenantId, id]
      );
      return { ok: true };
    });

    if (result.error) return fail(reply, result.error[0], result.error[1]);
    return reply.code(200).send({ success: true });
  });
}

module.exports = announcementsRoutes;
