const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const test = require('node:test');
const { buildPostgresApp } = require('./helpers/postgres-app');

test('live classes are managed by course staff and join links are scoped to the enrolled batch', async (t) => {
  const { app, container, databaseClient: db } = await buildPostgresApp(t);
  const [tenantId, otherTenantId, courseId, otherCourseId, batchId, otherBatchId, foreignBatchId] =
    Array.from({ length: 7 }, randomUUID);
  await db.query('INSERT INTO tenants(id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)',
    [tenantId, 'Campus', 'campus', otherTenantId, 'Other campus', 'other-campus']);
  await db.query(`INSERT INTO courses(id, tenant_id, code, title)
    VALUES ($1, $2, 'LIVE-101', 'Live course'), ($3, $4, 'OTHER-101', 'Other course')`,
    [courseId, tenantId, otherCourseId, otherTenantId]);
  await db.query(`INSERT INTO batches(id, course_id, name)
    VALUES ($1, $2, 'Batch A'), ($3, $2, 'Batch B'), ($4, $5, 'Other course batch')`,
    [batchId, courseId, otherBatchId, foreignBatchId, otherCourseId]);

  async function account(roleName, workspace, batch) {
    const id = randomUUID();
    await db.query("INSERT INTO users(id, email, password_hash, name) VALUES ($1, $2, 'unused', 'Test user')",
      [id, `${id}@example.test`]);
    await container.resolve('RoleAssignmentRepository').assignRole({ userId: id, tenantId: workspace, roleName });
    if (batch) {
      await db.query('INSERT INTO enrollments(id, tenant_id, course_id, student_user_id, batch_id) VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), workspace, courseId, id, batch]);
    }
    const token = container.resolve('TokenService').generateToken({ userId: id }, { expiresIn: '5m' });
    return { authorization: `Bearer ${token}`, 'x-tenant-id': workspace };
  }

  const instructor = await account('INSTRUCTOR', tenantId);
  const student = await account('STUDENT', tenantId, batchId);
  const otherBatchStudent = await account('STUDENT', tenantId, otherBatchId);
  const unenrolled = await account('STUDENT', tenantId);
  const otherTenant = await account('ADMIN', otherTenantId);
  const root = `/api/v1/internal/academics/courses/${courseId}/live-classes`;
  const call = (method, headers, suffix = '', payload) => app.inject({
    method, url: root + suffix, headers, payload
  });

  const at = minutes => new Date(Date.now() + minutes * 60_000).toISOString();
  const payload = {
    batchId, title: 'First live class', meetUrl: 'https://meet.google.com/abc-defg-hij?authuser=1',
    startsAt: at(30), endsAt: at(90)
  };
  assert.equal((await call('GET', {})).statusCode, 401);
  assert.equal((await call('GET', otherTenant)).statusCode, 404);
  assert.equal((await call('GET', unenrolled)).statusCode, 403);
  assert.equal((await call('POST', student, '', payload)).statusCode, 403);
  assert.equal((await call('POST', instructor, '', { ...payload, batchId: foreignBatchId })).statusCode, 400);
  assert.equal((await call('POST', instructor, '', { ...payload, meetUrl: 'https://example.test/abc-defg-hij' })).statusCode, 400);
  assert.equal((await call('POST', instructor, '', { ...payload, endsAt: at(20) })).statusCode, 400);

  const creation = await call('POST', instructor, '', payload);
  assert.equal(creation.statusCode, 201, creation.body);
  const { id, meetUrl } = creation.json().data;
  assert.equal(meetUrl, 'https://meet.google.com/abc-defg-hij');
  const schedule = await call('GET', student);
  assert.equal(schedule.statusCode, 200, schedule.body);
  assert.equal(schedule.headers['cache-control'], 'private, no-store');
  assert.equal(schedule.json().data[0].id, id);
  assert.equal(schedule.json().data[0].meetUrl, undefined);
  assert.deepEqual((await call('GET', otherBatchStudent)).json().data, []);
  assert.equal((await call('GET', student, `/${id}/join`)).statusCode, 409);
  assert.equal((await call('GET', otherBatchStudent, `/${id}/join`)).statusCode, 404);
  assert.equal((await call('DELETE', student, `/${id}`)).statusCode, 403);

  const reschedule = await call('PUT', instructor, `/${id}`, {
    ...payload, title: 'Rescheduled class', startsAt: at(5)
  });
  assert.equal(reschedule.statusCode, 200, reschedule.body);
  const joined = await call('GET', student, `/${id}/join`);
  assert.equal(joined.statusCode, 200, joined.body);
  assert.equal(joined.headers['cache-control'], 'private, no-store');
  assert.equal(joined.json().data.meetUrl, meetUrl);
  assert.equal((await call('GET', otherBatchStudent, `/${id}/join`)).statusCode, 404);
  assert.equal((await call('DELETE', instructor, `/${id}`)).statusCode, 200);
  assert.equal((await call('GET', student, `/${id}/join`)).statusCode, 404);
  assert.deepEqual((await call('GET', student)).json().data, []);
});

test('instructors connect separately and synchronize Google classes with their batch', async (t) => {
  const { app, container, databaseClient: db } = await buildPostgresApp(t);
  const config = {
    GOOGLE_CALENDAR_CLIENT_ID: 'test-client',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'test-secret',
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:3000/google-calendar/callback',
    GOOGLE_CALENDAR_TOKEN_KEY: 'f'.repeat(64)
  };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }

  const tenantId = randomUUID();
  const courseId = randomUUID();
  const batchId = randomUUID();
  const otherBatchId = randomUUID();
  await db.query("INSERT INTO tenants(id, name, slug) VALUES ($1, 'Campus', 'campus')", [tenantId]);
  await db.query("INSERT INTO courses(id, tenant_id, code, title) VALUES ($1, $2, 'GOOG-1', 'Calendar course')", [courseId, tenantId]);
  await db.query("INSERT INTO batches(id, course_id, name) VALUES ($1, $2, 'Batch A'), ($3, $2, 'Batch B')",
    [batchId, courseId, otherBatchId]);

  async function addUser(email, role, batch) {
    const id = randomUUID();
    await db.query("INSERT INTO users(id, email, password_hash, name) VALUES ($1, $2, 'unused', 'Test user')", [id, email]);
    await container.resolve('RoleAssignmentRepository').assignRole({ userId: id, tenantId, roleName: role });
    if (batch) {
      await db.query('INSERT INTO enrollments(id, tenant_id, course_id, student_user_id, batch_id) VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), tenantId, courseId, id, batch]);
    }
    const token = container.resolve('TokenService').generateToken({ userId: id }, { expiresIn: '5m' });
    return { authorization: `Bearer ${token}`, 'x-tenant-id': tenantId };
  }
  const admin = await addUser('admin@example.test', 'ADMIN');
  const instructor = await addUser('first@example.test', 'INSTRUCTOR');
  const otherInstructor = await addUser('second@example.test', 'INSTRUCTOR');
  const student = await addUser('learner@example.test', 'STUDENT', batchId);
  await addUser('outside@example.test', 'STUDENT', otherBatchId);

  const path = `/api/v1/internal/academics/courses/${courseId}/live-classes`;
  const call = (method, headers, suffix = '', payload) => app.inject({ method, url: path + suffix, headers, payload });

  const calendar = new Map();
  const googleCalls = [];
  let inviteFailure = true;
  let expectedChallenge;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { hostname, pathname, searchParams } = new URL(url);
    const { method, headers, body } = options;
    const json = (value, status = 200) => Response.json(value, { status });
    if (hostname === 'oauth2.googleapis.com') {
      if (body.get('grant_type') === 'authorization_code') {
        const challenge = createHash('sha256').update(body.get('code_verifier')).digest('base64url');
        assert.equal(challenge, expectedChallenge);
        const user = body.get('code');
        const idToken = jwt.sign({ sub: user, email: `${user}@workspace.example.test`, email_verified: true, hd: 'workspace.example.test' },
          'test-google-key', { audience: config.GOOGLE_CALENDAR_CLIENT_ID, issuer: 'https://accounts.google.com', expiresIn: '5m' });
        return json({ access_token: user, refresh_token: `refresh-${user}`, id_token: idToken, scope: [
          'https://www.googleapis.com/auth/calendar.events.owned',
          'https://www.googleapis.com/auth/meetings.space.settings'
        ].join(' ') });
      }
      return json({ access_token: body.get('refresh_token').replace('refresh-', '') });
    }
    const user = headers.Authorization.replace('Bearer ', '');
    if (hostname === 'meet.googleapis.com') {
      if (method === 'GET') return json({ name: 'spaces/meet-space' });
      assert.equal(pathname, '/v2/spaces/meet-space');
      assert.deepEqual(JSON.parse(body), { config: { accessType: 'RESTRICTED' } });
      googleCalls.push(`restricted:${user}`);
      return json({ config: { accessType: 'RESTRICTED' } });
    }
    assert.equal(hostname, 'www.googleapis.com');
    const eventId = pathname.split('/').at(-1);
    if (method === 'POST') {
      assert.equal(searchParams.get('conferenceDataVersion'), '1');
      const event = JSON.parse(body);
      assert.equal(event.attendees, undefined);
      const key = `${user}/${event.id}`;
      if (calendar.has(key)) return json({}, 409);
      const created = { ...event, hangoutLink: 'https://meet.google.com/abc-defg-hij' };
      calendar.set(key, created);
      googleCalls.push(`created:${user}`);
      return json(created);
    }

    const key = `${user}/${eventId}`;
    if (!calendar.has(key)) return json({}, 404);
    if (method === 'GET') return json(calendar.get(key));
    assert.equal(searchParams.get('sendUpdates'), 'all');
    if (method === 'DELETE') {
      calendar.delete(key);
      googleCalls.push(`cancelled:${user}`);
      return new Response(null, { status: 204 });
    }
    const changes = JSON.parse(body);
    if (changes.attendees) {
      assert.deepEqual(changes.attendees, [{ email: 'learner@example.test' }]);
      assert.equal(changes.guestsCanInviteOthers, false);
      assert.equal(changes.guestsCanSeeOtherGuests, false);
      assert.equal(googleCalls.at(-1), `restricted:${user}`);
      if (inviteFailure) {
        inviteFailure = false;
        return json({}, 503);
      }
      googleCalls.push(`invited:${user}`);
    } else {
      googleCalls.push(`rescheduled:${user}`);
    }
    return json({ ...calendar.get(key), ...changes });
  });

  assert.equal((await call('POST', instructor, '/google/connect')).statusCode, 403);
  assert.equal((await call('PUT', instructor, '/google/settings', { enabled: true })).statusCode, 403);
  assert.equal((await call('PUT', admin, '/google/settings', { enabled: true })).statusCode, 200);

  async function connect(headers, user, checkState = false) {
    const start = await call('POST', headers, '/google/connect');
    assert.equal(start.statusCode, 200, start.body);
    const url = new URL(start.json().data.url);
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.has('login_hint'), false);
    assert.ok(url.searchParams.get('prompt').split(' ').includes('select_account'));
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    expectedChallenge = url.searchParams.get('code_challenge');
    const payload = { state: url.searchParams.get('state'), code: user };
    if (checkState) assert.equal((await call('POST', otherInstructor, '/google/callback', payload)).statusCode, 400);
    const connected = await call('POST', headers, '/google/callback', payload);
    assert.equal(connected.statusCode, 200, connected.body);
    assert.equal((await call('POST', headers, '/google/callback', payload)).statusCode, 400);
  }
  await connect(instructor, 'first', true);
  await connect(otherInstructor, 'second');
  assert.equal((await call('GET', instructor)).json().googleCalendar.email, 'first@workspace.example.test');
  assert.equal((await call('GET', otherInstructor)).json().googleCalendar.email, 'second@workspace.example.test');
  assert.equal((await call('GET', student)).json().googleCalendar, undefined);
  const { rows: credentials } = await db.query('SELECT encrypted_refresh_token FROM google_calendar_connections');
  assert.equal(credentials.length, 2);
  assert.ok(credentials.every(row => !row.encrypted_refresh_token.includes('refresh-')));

  const at = minutes => new Date(Date.now() + minutes * 60_000).toISOString();
  const payload = { batchId, requestId: randomUUID(), createGoogleMeet: true, title: 'Connected class', startsAt: at(5), endsAt: at(65) };
  assert.equal((await call('POST', instructor, '', payload)).statusCode, 502);
  assert.deepEqual((await call('GET', student)).json().data, []);
  const created = await call('POST', instructor, '', payload);
  assert.equal(created.statusCode, 201, created.body);
  assert.equal((await call('POST', instructor, '', payload)).statusCode, 201);
  assert.deepEqual(googleCalls, ['created:first', 'restricted:first', 'restricted:first', 'invited:first']);
  const { id } = created.json().data;
  assert.equal((await call('POST', otherInstructor, '', { ...payload, requestId: randomUUID() })).statusCode, 201);
  assert.ok(googleCalls.includes('created:second'));
  assert.equal((await call('GET', student, `/${id}/join`)).json().data.meetUrl, 'https://meet.google.com/abc-defg-hij');
  assert.equal((await call('DELETE', otherInstructor, `/${id}`)).statusCode, 403);
  assert.equal((await call('DELETE', instructor, '/google/connection')).statusCode, 409);
  assert.equal((await call('PUT', instructor, `/${id}`, { title: 'New time', startsAt: at(20), endsAt: at(80) })).statusCode, 200);
  assert.equal(googleCalls.at(-1), 'rescheduled:first');
  assert.equal((await call('DELETE', instructor, `/${id}`)).statusCode, 200);
  assert.equal(googleCalls.at(-1), 'cancelled:first');
  assert.equal((await call('DELETE', instructor, '/google/connection')).statusCode, 200);
});
