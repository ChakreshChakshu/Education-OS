const google = require('../../../integrations/googleCalendar');

async function googleCalendarStatus(container, db, request) {
  const config = google.configuration();
  if (!config) return { configured: false };
  const { tenantId, liveClassAccess: { userId } } = request;
  const { rows: [status] } = await db.query(`
    SELECT t.google_calendar_enabled AS enabled, g.email
    FROM tenants t
    LEFT JOIN google_calendar_connections g ON g.tenant_id = t.id AND g.user_id = $2
    WHERE t.id = $1
  `, [tenantId, userId]);
  const canConfigure = await isTenantManager(container, request);
  return { configured: true, enabled: Boolean(status?.enabled), email: status?.email || null, canConfigure };
}

function isTenantManager(container, request) {
  return container.resolve('RoleAssignmentRepository').hasPermission({
    userId: request.liveClassAccess.userId, tenantId: request.tenantId, permissionKey: 'tenant.manage'
  });
}

async function hasUpcomingClasses(client, tenantId, userId) {
  const { rows: [result] } = await client.query(`
    SELECT EXISTS (
      SELECT 1 FROM live_classes l JOIN batches b ON b.id = l.batch_id
      JOIN courses c ON c.id = b.course_id
      WHERE c.tenant_id = $1 AND l.google_host_user_id = $2
        AND l.cancelled_at IS NULL AND l.ends_at > NOW()
    ) AS upcoming
  `, [tenantId, userId]);
  return result.upcoming;
}

function registerGoogleCalendarRoutes(fastify, { container, db, params, requireManager }) {
  function routeOptions(body) {
    return { preHandler: requireManager, schema: { params, ...(body && { body }) } };
  }

  const reject = (reply, status, error) => reply.code(status).send({ success: false, error });

  fastify.put('/google/settings', routeOptions({
    type: 'object', required: ['enabled'], properties: { enabled: { type: 'boolean' } }
  }), async (request, reply) => {
    if (!await isTenantManager(container, request)) return reject(reply, 403, 'Only institute admins can change this setting.');
    if (!google.configuration()) return reject(reply, 503, 'Google Calendar is unavailable.');
    await db().query('UPDATE tenants SET google_calendar_enabled = $2 WHERE id = $1', [request.tenantId, request.body.enabled]);
    return { success: true };
  });

  fastify.post('/google/connect', routeOptions(), async (request, reply) => {
    const config = google.configuration();
    if (!config) return reject(reply, 503, 'Google Calendar is unavailable.');
    const { tenantId, liveClassAccess: { userId }, params: { courseId } } = request;
    const { rows: [tenant] } = await db().query('SELECT google_calendar_enabled FROM tenants WHERE id = $1', [tenantId]);
    if (!tenant?.google_calendar_enabled) return reject(reply, 403, 'Ask your institute admin to enable Google Calendar.');
    const { url, stateHash, verifier } = google.authorization(config);
    await db().query(`
      INSERT INTO google_calendar_oauth_attempts (tenant_id, user_id, course_id, state_hash, verifier, expires_at)
      VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL '10 minutes')
      ON CONFLICT (tenant_id, user_id) DO UPDATE SET course_id = EXCLUDED.course_id,
        state_hash = EXCLUDED.state_hash, verifier = EXCLUDED.verifier, expires_at = EXCLUDED.expires_at
    `, [tenantId, userId, courseId, stateHash, verifier]);
    return { success: true, data: { url, callbackOrigin: new URL(config.redirectUri).origin } };
  });

  fastify.post('/google/callback', routeOptions({
    type: 'object', required: ['code', 'state'], properties: {
      code: { type: 'string', minLength: 1, maxLength: 2048 },
      state: { type: 'string', pattern: '^[A-Za-z0-9_-]{43}$' }
    }
  }), async (request, reply) => {
    const config = google.configuration();
    if (!config) return reject(reply, 503, 'Google Calendar is unavailable.');
    const { tenantId, liveClassAccess: { userId }, params: { courseId } } = request;
    const { code, state } = request.body;
    try {
      const connected = await db().transaction(async client => {
        const context = `${tenantId}/${userId}`;
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [context]);
        const { rows: [attempt] } = await client.query(`
          DELETE FROM google_calendar_oauth_attempts a USING tenants t
          WHERE a.tenant_id = $1 AND a.user_id = $2 AND a.course_id = $3 AND a.state_hash = $4
            AND a.expires_at > NOW() AND t.id = a.tenant_id AND t.google_calendar_enabled
          RETURNING a.verifier
        `, [tenantId, userId, courseId, google.digest(state).digest('hex')]);
        if (!attempt) return false;
        const account = await google.exchange(config, code, attempt.verifier);
        const { rows: [current] } = await client.query(`
          SELECT google_subject FROM google_calendar_connections
          WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE
        `, [tenantId, userId]);
        if (current && current.google_subject !== account.subject && await hasUpcomingClasses(client, tenantId, userId)) {
          throw new google.GoogleCalendarError('Reconnect the account that hosts your upcoming classes.', 409);
        }
        await client.query(`
          INSERT INTO google_calendar_connections (tenant_id, user_id, google_subject, email, encrypted_refresh_token)
          VALUES ($1, $2, $3, $4, $5)
          ON CONFLICT (tenant_id, user_id) DO UPDATE SET google_subject = EXCLUDED.google_subject,
            email = EXCLUDED.email, encrypted_refresh_token = EXCLUDED.encrypted_refresh_token
        `, [tenantId, userId, account.subject, account.email, google.encryptRefresh(config, context, account.refreshToken)]);
        return true;
      });
      if (!connected) return reject(reply, 400, 'The Google connection request expired. Start again from Live Classes.');
      return { success: true };
    } catch (error) {
      if (error instanceof google.GoogleCalendarError) return reject(reply, error.statusCode, error.message);
      if (error.code === '23505' && error.constraint === 'google_calendar_connections_tenant_id_google_subject_key') {
        return reject(reply, 409, 'This Google account is already connected by an instructor in this institute.');
      }
      throw error;
    }
  });

  fastify.delete('/google/connection', routeOptions(), async (request, reply) => {
    const { tenantId, liveClassAccess: { userId } } = request;
    const disconnected = await db().transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}/${userId}`]);
      await client.query(`
        SELECT 1 FROM google_calendar_connections WHERE tenant_id = $1 AND user_id = $2 FOR UPDATE
      `, [tenantId, userId]);
      if (await hasUpcomingClasses(client, tenantId, userId)) return false;
      await client.query('DELETE FROM google_calendar_connections WHERE tenant_id = $1 AND user_id = $2', [tenantId, userId]);
      await client.query('DELETE FROM google_calendar_oauth_attempts WHERE tenant_id = $1 AND user_id = $2', [tenantId, userId]);
      return true;
    });
    if (!disconnected) return reject(reply, 409, 'Cancel or finish your upcoming Google classes before disconnecting.');
    return { success: true };
  });
}

module.exports = { registerGoogleCalendarRoutes, googleCalendarStatus };
