const { randomUUID } = require('node:crypto');
const { getUserId, requireTenant } = require('../../../middleware/tenantScope');
const { requireActiveEnrollment } = require('../courseEnrollment');
const google = require('../../../integrations/googleCalendar');
const { registerGoogleCalendarRoutes, googleCalendarStatus } = require('./liveClassGoogleCalendar');

const uuid = { type: 'string', format: 'uuid' };
const params = { type: 'object', required: ['courseId'], properties: { courseId: uuid } };
const sessionParams = {
  ...params, required: ['courseId', 'id'], properties: { ...params.properties, id: uuid }
};
const schedule = {
  type: 'object',
  required: ['title', 'startsAt', 'endsAt'],
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 150 },
    meetUrl: { type: 'string', maxLength: 512 },
    startsAt: { type: 'string', format: 'date-time' },
    endsAt: { type: 'string', format: 'date-time' }
  }
};
const joinLeadTimeMs = 10 * 60 * 1000;

function fail(reply, status, error) {
  return reply.code(status).send({ success: false, error });
}

function parseSchedule({ title, startsAt, endsAt }) {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  if (!title.trim() || !(start > Date.now() && end > start)) return null;
  return { title: title.trim(), startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() };
}

function serialize(row, { canManage, userId }) {
  return {
    id: row.id, batchId: row.batch_id, batchName: row.batch_name, title: row.title,
    startsAt: row.starts_at, endsAt: row.ends_at,
    joinOpensAt: new Date(new Date(row.starts_at).getTime() - joinLeadTimeMs),
    ...(canManage && {
      meetUrl: row.meet_url,
      googleManaged: Boolean(row.google_event_id),
      canEdit: !row.google_event_id || row.google_host_user_id === userId
    })
  };
}

async function liveClassRoutes(fastify, { container }) {
  const db = () => container.resolve('DatabaseClient');
  const query = (...args) => db().query(...args);
  fastify.decorateRequest('liveClassAccess', null);

  fastify.addHook('preHandler', async (request, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    if (!requireTenant(request, reply)) return;
    const course = await container.resolve('CourseRepository').findById(request.params.courseId);
    if (!course || course.tenantId !== request.tenantId) {
      return fail(reply, 404, 'Course not found.');
    }
    const userId = getUserId(request);
    const canManage = await container.resolve('RoleAssignmentRepository').hasPermission({
      userId, tenantId: course.tenantId, organizationId: course.organizationId, permissionKey: 'lesson.publish'
    });
    const enrollment = canManage ? null : await requireActiveEnrollment(request, reply, container, userId, course.id);
    if (!canManage && !enrollment) return;
    request.liveClassAccess = { canManage, userId, batchId: enrollment?.batchId || null };
  });

  async function requireManager(request, reply) {
    if (!request.liveClassAccess.canManage) {
      return fail(reply, 403, 'You cannot schedule classes for this course.');
    }
  }

  registerGoogleCalendarRoutes(fastify, { container, db, params, requireManager });

  const upcoming = `
    SELECT c.*, b.name AS batch_name FROM live_classes c
    JOIN batches b ON b.id = c.batch_id
    WHERE b.course_id = $1 AND b.deleted_at IS NULL AND b.status = 'ACTIVE'
      AND c.cancelled_at IS NULL AND c.ends_at > NOW()
  `;

  fastify.get('/', { schema: { params } }, async (request) => {
    const { courseId } = request.params;
    const { canManage, batchId } = request.liveClassAccess;
    const { rows } = await query(`${upcoming}
      AND ($2::boolean OR c.batch_id = $3)
      ORDER BY c.starts_at, c.id`, [courseId, canManage, batchId]);
    const batches = canManage ? await container.resolve('BatchRepository').findByCourseId(courseId) : [];
    return {
      success: true, canManage,
      data: rows.map(row => serialize(row, request.liveClassAccess)),
      ...(canManage && { googleCalendar: await googleCalendarStatus(container, db(), request) }),
      batches: batches.filter(batch => batch.status === 'ACTIVE').map(({ id, name }) => ({ id, name }))
    };
  });

  const createBody = {
    ...schedule,
    required: [...schedule.required, 'batchId'],
    properties: {
      ...schedule.properties, batchId: uuid,
      createGoogleMeet: { type: 'boolean' }, requestId: uuid
    }
  };
  fastify.post('/', { preHandler: requireManager, schema: { params, body: createBody } }, async (request, reply) => {
    const values = parseSchedule(request.body);
    if (!values) return fail(reply, 400, 'Enter a title and a future start time before the end time.');
    if (request.body.createGoogleMeet) {
      try {
        const row = await createGoogleClass(db(), request, values);
        return reply.code(201).send({ success: true, data: serialize(row, request.liveClassAccess) });
      } catch (error) {
        if (error instanceof google.GoogleCalendarError) return fail(reply, error.statusCode, error.message);
        throw error;
      }
    }
    const code = google.meetCode(request.body.meetUrl);
    if (!code) return fail(reply, 400, 'Enter a Google Meet meeting link.');
    const { rows } = await query(`
      INSERT INTO live_classes (id, batch_id, title, meet_url, starts_at, ends_at)
      SELECT $1, b.id, $4, $5, $6, $7 FROM batches b
      WHERE b.id = $2 AND b.course_id = $3 AND b.deleted_at IS NULL AND b.status = 'ACTIVE'
      RETURNING *
    `, [randomUUID(), request.body.batchId, request.params.courseId,
      values.title, `https://meet.google.com/${code}`, values.startsAt, values.endsAt]);
    if (!rows.length) return fail(reply, 400, 'Select an active batch from this course.');
    return reply.code(201).send({ success: true, data: serialize(rows[0], request.liveClassAccess) });
  });

  // PUT replaces schedule details. The batch is fixed when the class is created.
  fastify.put('/:id', { preHandler: requireManager, schema: { params: sessionParams, body: schedule } }, async (request, reply) => {
    const values = parseSchedule(request.body);
    if (!values) return fail(reply, 400, 'Enter a title and a future start time before the end time.');
    return changeClass(request, reply, values);
  });

  fastify.delete('/:id', { preHandler: requireManager, schema: { params: sessionParams } }, changeClass);

  async function changeClass(request, reply, values) {
    try {
      return await db().transaction(async (client) => {
        const { courseId, id } = request.params;
        const { rows: [session] } = await client.query(`${upcoming} AND c.id = $2 FOR UPDATE OF c`, [courseId, id]);
        if (!session) return fail(reply, 404, 'Upcoming live class not found.');
        let meetUrl = session.meet_url;
        if (session.google_event_id) {
          if (session.google_host_user_id !== request.liveClassAccess.userId) {
            return fail(reply, 403, 'Only the connected Google host can change this class.');
          }
          const { token } = await googleConnection(client, request, session.google_host_subject);
          if (values) await google.rescheduleClass(token, session.google_event_id, values);
          else await google.cancelClass(token, session.google_event_id);
        } else if (values) {
          const code = google.meetCode(request.body.meetUrl);
          if (!code) return fail(reply, 400, 'Enter a Google Meet meeting link.');
          meetUrl = `https://meet.google.com/${code}`;
        }
        if (!values) {
          await client.query('UPDATE live_classes SET cancelled_at = NOW() WHERE id = $1', [id]);
          return { success: true };
        }
        const { rows: [updated] } = await client.query(`
          UPDATE live_classes SET title = $2, meet_url = $3, starts_at = $4, ends_at = $5
          WHERE id = $1 RETURNING *
        `, [id, values.title, meetUrl, values.startsAt, values.endsAt]);
        return { success: true, data: serialize({ ...updated, batch_name: session.batch_name }, request.liveClassAccess) };
      });
    } catch (error) {
      if (error instanceof google.GoogleCalendarError) return fail(reply, error.statusCode, error.message);
      throw error;
    }
  }

  fastify.get('/:id/join', { schema: { params: sessionParams } }, async (request, reply) => {
    const { courseId, id } = request.params;
    const { canManage, batchId } = request.liveClassAccess;
    const { rows: [session] } = await query(`${upcoming}
      AND c.id = $2 AND ($3::boolean OR c.batch_id = $4)`, [courseId, id, canManage, batchId]);
    if (!session) return fail(reply, 404, 'Upcoming live class not found.');
    if (new Date(session.starts_at).getTime() - Date.now() > joinLeadTimeMs) {
      return fail(reply, 409, 'You can join 10 minutes before the class starts.');
    }
    return { success: true, data: { meetUrl: session.meet_url } };
  });
}

async function googleConnection(client, request, subject) {
  const config = google.configuration();
  if (!config) throw new google.GoogleCalendarError('Google Calendar is unavailable.', 503);
  const { tenantId, liveClassAccess: { userId } } = request;
  const { rows: [credential] } = await client.query(`
    SELECT google_subject, encrypted_refresh_token FROM google_calendar_connections
    WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE
  `, [tenantId, userId]);
  if (!credential || (subject && subject !== credential.google_subject)) {
    throw new google.GoogleCalendarError('Connect the Google account that owns this class.', 409);
  }
  const token = await google.accessToken(config, `${tenantId}/${userId}`, credential);
  return { token, subject: credential.google_subject };
}

function createGoogleClass(db, request, values) {
  const { tenantId, liveClassAccess: { userId }, params: { courseId },
    body: { batchId, requestId } } = request;
  if (!requestId) throw new google.GoogleCalendarError('A scheduling request ID is required.', 400);
  return db.transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [requestId]);
    const { rows: [batch] } = await client.query(`
      SELECT b.name, t.google_calendar_enabled
      FROM batches b JOIN courses c ON c.id = b.course_id JOIN tenants t ON t.id = c.tenant_id
      WHERE b.id = $1 AND c.id = $2 AND t.id = $3 AND b.deleted_at IS NULL AND b.status = 'ACTIVE'
    `, [batchId, courseId, tenantId]);
    if (!batch) throw new google.GoogleCalendarError('Select an active batch from this course.', 400);
    if (!batch.google_calendar_enabled) throw new google.GoogleCalendarError('Ask your institute admin to enable Google Calendar.', 403);
    const { rows: [existing] } = await client.query('SELECT * FROM live_classes WHERE id = $1', [requestId]);
    if (existing) {
      if (existing.batch_id === batchId && existing.google_host_user_id === userId && !existing.cancelled_at) {
        return { ...existing, batch_name: batch.name };
      }
      throw new google.GoogleCalendarError('This request ID was already used. Start a new class.', 409);
    }
    const { token, subject } = await googleConnection(client, request);
    const { rows: attendees } = await client.query(`
      SELECT DISTINCT lower(u.email) AS email FROM enrollments e
      JOIN users u ON u.id = e.student_user_id
      WHERE e.batch_id = $1 AND e.course_id = $2 AND e.tenant_id = $3
        AND e.status = 'ACTIVE' AND u.status = 'ACTIVE' AND u.deleted_at IS NULL
      ORDER BY email
    `, [batchId, courseId, tenantId]);
    const { eventId, meetUrl } = await google.createClass(token, `${tenantId}/${userId}/${requestId}`,
      values, attendees.map(row => row.email));
    const { rows: [saved] } = await client.query(`
      INSERT INTO live_classes (id, batch_id, title, meet_url, starts_at, ends_at,
        google_event_id, google_host_user_id, google_host_subject)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *
    `, [requestId, batchId, values.title, meetUrl, values.startsAt, values.endsAt, eventId, userId, subject]);
    return { ...saved, batch_name: batch.name };
  });
}

module.exports = liveClassRoutes;
