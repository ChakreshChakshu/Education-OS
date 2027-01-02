const { getUserId, requireTenant } = require('../../../middleware/tenantScope');

const uuid = { type: 'string', format: 'uuid' };

const idParamsSchema = {
  type: 'object',
  required: ['id'],
  properties: { id: uuid }
};

const listQuerySchema = {
  type: 'object',
  properties: {
    unreadOnly: { type: 'boolean' },
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    cursor: { type: 'string', maxLength: 512 }
  }
};

function fail(reply, status, error) {
  return reply.code(status).send({ success: false, error });
}

function serialize(row) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    type: row.type,
    category: row.category,
    title: row.title,
    body: row.body,
    dataJson: typeof row.data_json === 'string' ? JSON.parse(row.data_json) : (row.data_json || {}),
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
  };
}

function encodeCursor(row) {
  return Buffer.from(
    JSON.stringify({ t: new Date(row.created_at).toISOString(), id: row.id })
  ).toString('base64url');
}

function decodeCursor(raw) {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (
      typeof parsed?.t !== 'string' ||
      Number.isNaN(Date.parse(parsed.t)) ||
      typeof parsed?.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.id)
    ) {
      return null;
    }
    return { createdAt: new Date(parsed.t).toISOString(), id: parsed.id };
  } catch {
    return null;
  }
}

async function notificationsRoutes(fastify, { container }) {
  const db = () => container.resolve('DatabaseClient');

  fastify.addHook('preHandler', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!requireTenant(request, reply)) return;
  });

  fastify.get('/', { schema: { querystring: listQuerySchema } }, async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const { unreadOnly, limit: rawLimit, cursor: rawCursor } = request.query || {};
    const limit = Math.min(Math.max(rawLimit || 20, 1), 50);

    let cursor = null;
    if (rawCursor) {
      cursor = decodeCursor(rawCursor);
      if (!cursor) return fail(reply, 400, 'Invalid pagination cursor.');
    }

    const params = [request.tenantId, userId];
    const where = ['tenant_id = $1', 'user_id = $2'];

    if (unreadOnly) {
      where.push('read_at IS NULL');
    }
    if (cursor) {
      params.push(cursor.createdAt, cursor.id);
      const tIdx = params.length - 1;
      const idIdx = params.length;
      where.push(`(created_at < $${tIdx}::timestamptz OR (created_at = $${tIdx}::timestamptz AND id < $${idIdx}::uuid))`);
    }

    params.push(limit + 1);
    const { rows } = await db().query(
      `SELECT id, tenant_id, type, category, title, body, data_json, read_at, created_at
       FROM notifications
       WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT $${params.length}`,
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

  fastify.get('/unread-count', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const { rows } = await db().query(
      `SELECT COUNT(*)::int AS count
       FROM notifications
       WHERE tenant_id = $1 AND user_id = $2 AND read_at IS NULL`,
      [request.tenantId, userId]
    );

    return { success: true, count: rows[0]?.count || 0 };
  });

  fastify.patch('/:id/read', { schema: { params: idParamsSchema } }, async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const { rows } = await db().query(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND tenant_id = $2 AND user_id = $3
       RETURNING id`,
      [request.params.id, request.tenantId, userId]
    );

    if (!rows.length) {
      return fail(reply, 404, 'Notification not found.');
    }

    return reply.code(200).send({ success: true });
  });

  fastify.post('/read-all', async (request, reply) => {
    const userId = getUserId(request);
    if (!userId) return fail(reply, 401, 'Unauthorized.');

    const result = await db().query(
      `UPDATE notifications
       SET read_at = NOW()
       WHERE tenant_id = $1 AND user_id = $2 AND read_at IS NULL`,
      [request.tenantId, userId]
    );

    return reply.code(200).send({ success: true, updatedCount: result.rowCount || 0 });
  });
}

module.exports = notificationsRoutes;
