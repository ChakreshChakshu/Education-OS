const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
const { buildPostgresApp } = require('./helpers/postgres-app');

async function createCommunicationTables(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS announcements (
      id UUID PRIMARY KEY,
      tenant_id UUID NOT NULL REFERENCES tenants(id),
      scope VARCHAR(20) NOT NULL CHECK (scope IN ('TENANT', 'COURSE', 'BATCH')),
      course_id UUID REFERENCES courses(id) ON DELETE CASCADE,
      batch_id UUID REFERENCES batches(id) ON DELETE CASCADE,
      title VARCHAR(255) NOT NULL CHECK (char_length(btrim(title)) > 0),
      body TEXT NOT NULL CHECK (char_length(btrim(body)) > 0),
      priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'IMPORTANT', 'URGENT')),
      is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
      send_email BOOLEAN NOT NULL DEFAULT FALSE,
      status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
      author_user_id UUID NOT NULL REFERENCES users(id),
      author_role VARCHAR(32) NOT NULL CHECK (author_role IN ('ADMIN', 'INSTRUCTOR')),
      published_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      deleted_at TIMESTAMPTZ,
      CONSTRAINT chk_announcements_scope_target CHECK (
        (scope = 'TENANT' AND course_id IS NULL AND batch_id IS NULL) OR
        (scope = 'COURSE' AND course_id IS NOT NULL AND batch_id IS NULL) OR
        (scope = 'BATCH'  AND course_id IS NOT NULL AND batch_id IS NOT NULL)
      ),
      CONSTRAINT chk_announcements_published_at CHECK (
        status <> 'PUBLISHED' OR published_at IS NOT NULL
      )
    )
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS notifications (
      id UUID PRIMARY KEY,
      tenant_id UUID NOT NULL REFERENCES tenants(id),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      announcement_id UUID REFERENCES announcements(id) ON DELETE CASCADE,
      type VARCHAR(64) NOT NULL,
      category VARCHAR(32) NOT NULL DEFAULT 'ANNOUNCEMENT'
        CHECK (category IN ('ANNOUNCEMENT', 'COURSE', 'SYSTEM')),
      title VARCHAR(255) NOT NULL,
      body TEXT NOT NULL,
      data_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_user_announcement
      ON notifications (user_id, announcement_id)
      WHERE announcement_id IS NOT NULL
  `);
}

test('announcements and notifications enforce RBAC, scoping, idempotency, and outbox events', async (t) => {
  const { app, container, databaseClient: db } = await buildPostgresApp(t);
  await createCommunicationTables(db);

  const [tenantId, otherTenantId, orgId, courseId, otherCourseId, foreignCourseId, batchAId, batchBId] =
    Array.from({ length: 8 }, randomUUID);

  await db.query(
    'INSERT INTO tenants(id, name, slug) VALUES ($1, $2, $3), ($4, $5, $6)',
    [tenantId, 'Main Campus', 'main-campus', otherTenantId, 'Other Campus', 'other-campus']
  );
  await db.query(
    'INSERT INTO organizations(id, tenant_id, name, code) VALUES ($1, $2, $3, $4)',
    [orgId, tenantId, 'Engineering Dept', 'ENG']
  );
  await db.query(
    `INSERT INTO courses(id, tenant_id, code, title)
     VALUES ($1, $2, 'CS-101', 'Algorithms'), ($3, $2, 'CS-202', 'Systems'), ($4, $5, 'EXT-900', 'External')`,
    [courseId, tenantId, otherCourseId, foreignCourseId, otherTenantId]
  );
  await db.query(
    `INSERT INTO batches(id, course_id, name)
     VALUES ($1, $2, 'Batch A'), ($3, $2, 'Batch B')`,
    [batchAId, courseId, batchBId]
  );

  async function createAccount(name, roleName, workspace, { organizationId = null, enrollments = [] } = {}) {
    const id = randomUUID();
    await db.query(
      "INSERT INTO users(id, email, password_hash, name) VALUES ($1, $2, 'unused', $3)",
      [id, `${id}@example.test`, name]
    );
    await container.resolve('RoleAssignmentRepository').assignRole({
      userId: id, tenantId: workspace, organizationId, roleName
    });
    for (const { course, batch = null } of enrollments) {
      await db.query(
        'INSERT INTO enrollments(id, tenant_id, course_id, student_user_id, batch_id) VALUES ($1, $2, $3, $4, $5)',
        [randomUUID(), workspace, course, id, batch]
      );
    }
    const token = container.resolve('TokenService').generateToken({ userId: id }, { expiresIn: '5m' });
    return {
      id,
      headers: { authorization: `Bearer ${token}`, 'x-tenant-id': workspace }
    };
  }

  const admin = await createAccount('Campus Admin', 'ADMIN', tenantId);
  const orgAdmin = await createAccount('Org Admin', 'ADMIN', tenantId, { organizationId: orgId });
  const instructor1 = await createAccount('Prof One', 'INSTRUCTOR', tenantId);
  const instructor2 = await createAccount('Prof Two', 'INSTRUCTOR', tenantId);
  const studentA = await createAccount('Student A', 'STUDENT', tenantId, {
    enrollments: [{ course: courseId, batch: batchAId }]
  });
  const studentB = await createAccount('Student B', 'STUDENT', tenantId, {
    enrollments: [{ course: courseId, batch: batchBId }]
  });
  const unenrolled = await createAccount('Student U', 'STUDENT', tenantId);
  const otherTenantAdmin = await createAccount('Other Admin', 'ADMIN', otherTenantId);

  const annUrl = '/api/v1/internal/announcements';
  const notifUrl = '/api/v1/internal/notifications';
  const call = (method, url, headers, payload) => app.inject({ method, url, headers, payload });

  // 1. Unauthenticated request rejected
  assert.equal((await call('GET', annUrl, {})).statusCode, 401);

  // 2. Student cannot create announcement
  assert.equal(
    (await call('POST', annUrl, studentA.headers, {
      title: 'Nope', body: 'Nope', scope: 'TENANT', status: 'PUBLISHED'
    })).statusCode,
    403
  );

  // 3. Org-scoped admin cannot post TENANT-wide announcement
  assert.equal(
    (await call('POST', annUrl, orgAdmin.headers, {
      title: 'Org attempt', body: 'Should fail', scope: 'TENANT', status: 'PUBLISHED'
    })).statusCode,
    403
  );

  // 4. Instructor cannot post TENANT-wide or cross-tenant course announcement
  assert.equal(
    (await call('POST', annUrl, instructor1.headers, {
      title: 'Campus', body: 'Nope', scope: 'TENANT', status: 'PUBLISHED'
    })).statusCode,
    403
  );
  assert.equal(
    (await call('POST', annUrl, instructor1.headers, {
      title: 'Foreign', body: 'Nope', scope: 'COURSE', courseId: foreignCourseId, status: 'PUBLISHED'
    })).statusCode,
    404
  );

  // 5. Batch mismatch rejected
  const otherCourseBatchId = randomUUID();
  await db.query("INSERT INTO batches(id, course_id, name) VALUES ($1, $2, 'Systems Batch')",
    [otherCourseBatchId, otherCourseId]);
  assert.equal(
    (await call('POST', annUrl, instructor1.headers, {
      title: 'Mismatch', body: 'Nope', scope: 'BATCH',
      courseId, batchId: otherCourseBatchId, status: 'PUBLISHED'
    })).statusCode,
    404
  );

  // 6. Admin publishes TENANT-wide announcement with sendEmail: true
  const tenantCreate = await call('POST', annUrl, admin.headers, {
    title: 'Welcome Campus',
    body: 'Spring term starts Monday.',
    priority: 'IMPORTANT',
    scope: 'TENANT',
    isPinned: true,
    sendEmail: true,
    status: 'PUBLISHED',
    // Spoofed fields must be ignored
    courseTitle: 'FAKE',
    courseCode: 'FAKE',
    authorRole: 'STUDENT'
  });
  assert.equal(tenantCreate.statusCode, 201, tenantCreate.body);
  const tenantAnn = tenantCreate.json().data;
  assert.equal(tenantAnn.authorRole, 'ADMIN');
  assert.equal(tenantAnn.authorName, 'Campus Admin');
  assert.equal(tenantAnn.courseTitle, null);
  assert.equal(tenantAnn.isPinned, true);
  assert.ok(tenantAnn.publishedAt);

  // Outbox event queued for sendEmail: true, author excluded from in-app notifications
  const { rows: outboxRows } = await db.query(
    `SELECT event_name, aggregate_type, aggregate_id, payload
     FROM outbox_events WHERE aggregate_id = $1`,
    [tenantAnn.id]
  );
  assert.equal(outboxRows.length, 1);
  assert.equal(outboxRows[0].event_name, 'AnnouncementPublished');
  assert.equal(outboxRows[0].aggregate_type, 'Announcement');

  const { rows: authorNotifs } = await db.query(
    'SELECT id FROM notifications WHERE user_id = $1 AND announcement_id = $2',
    [admin.id, tenantAnn.id]
  );
  assert.equal(authorNotifs.length, 0);

  // Student A received tenant notification
  const unreadBefore = await call('GET', `${notifUrl}/unread-count`, studentA.headers);
  assert.equal(unreadBefore.statusCode, 200);
  assert.equal(unreadBefore.json().count, 1);

  // 7. Instructor 1 creates DRAFT -> edits -> publishes (idempotent)
  const draftRes = await call('POST', annUrl, instructor1.headers, {
    title: 'Draft Notice',
    body: 'Initial draft body',
    scope: 'BATCH',
    courseId,
    batchId: batchAId,
    courseTitle: 'Spoofed Course',
    sendEmail: true,
    status: 'DRAFT'
  });
  assert.equal(draftRes.statusCode, 201);
  const batchAnn = draftRes.json().data;
  assert.equal(batchAnn.courseTitle, 'Algorithms');
  assert.equal(batchAnn.courseCode, 'CS-101');
  assert.equal(batchAnn.batchName, 'Batch A');
  assert.equal(batchAnn.status, 'DRAFT');

  // Instructor 2 cannot edit/publish/delete Instructor 1's announcement
  assert.equal((await call('PATCH', `${annUrl}/${batchAnn.id}`, instructor2.headers, { title: 'Hijack' })).statusCode, 403);
  assert.equal((await call('POST', `${annUrl}/${batchAnn.id}/publish`, instructor2.headers, {})).statusCode, 403);
  assert.equal((await call('DELETE', `${annUrl}/${batchAnn.id}`, instructor2.headers)).statusCode, 403);

  // Instructor 1 cannot manage admin's TENANT announcement
  assert.equal((await call('PATCH', `${annUrl}/${tenantAnn.id}`, instructor1.headers, { title: 'Nope' })).statusCode, 403);

  // Student A does NOT see drafts
  const studentListDraftPhase = await call('GET', annUrl, studentA.headers);
  assert.equal(studentListDraftPhase.json().data.length, 1);
  assert.equal((await call('GET', `${annUrl}?status=DRAFT`, studentA.headers)).json().data.length, 0);

  // Instructor 1 updates draft and publishes twice (must remain idempotent)
  const patchRes = await call('PATCH', `${annUrl}/${batchAnn.id}`, instructor1.headers, {
    title: 'Batch A Lab Moved',
    body: 'Lab moves to Room 204.'
  });
  assert.equal(patchRes.statusCode, 200);
  assert.equal(patchRes.json().data.title, 'Batch A Lab Moved');

  const pub1 = await call('POST', `${annUrl}/${batchAnn.id}/publish`, instructor1.headers, {});
  const pub2 = await call('POST', `${annUrl}/${batchAnn.id}/publish`, instructor1.headers, {});
  assert.equal(pub1.statusCode, 200);
  assert.equal(pub2.statusCode, 200);
  assert.equal(pub1.json().data.status, 'PUBLISHED');

  const { rows: batchNotifs } = await db.query(
    'SELECT user_id FROM notifications WHERE announcement_id = $1',
    [batchAnn.id]
  );
  assert.deepEqual(batchNotifs.map((r) => r.user_id), [studentA.id]);

  const { rows: batchOutbox } = await db.query(
    'SELECT id FROM outbox_events WHERE aggregate_id = $1',
    [batchAnn.id]
  );
  assert.equal(batchOutbox.length, 1);

  // 8. Student visibility check: A sees 2 (pinned tenant first), B & unenrolled see 1, other tenant sees 0
  const listA = (await call('GET', annUrl, studentA.headers)).json().data;
  assert.equal(listA.length, 2);
  assert.equal(listA[0].id, tenantAnn.id);
  assert.equal(listA[1].id, batchAnn.id);
  assert.equal((await call('GET', annUrl, studentB.headers)).json().data.length, 1);
  assert.equal((await call('GET', annUrl, unenrolled.headers)).json().data.length, 1);
  assert.equal((await call('GET', annUrl, otherTenantAdmin.headers)).json().data.length, 0);

  // 9. Notifications pagination, mark read isolation, and read-all
  const page1 = await call('GET', `${notifUrl}?limit=1`, studentA.headers);
  assert.equal(page1.statusCode, 200);
  assert.equal(page1.json().data.length, 1);
  assert.ok(page1.json().nextCursor);
  const page2 = await call('GET', `${notifUrl}?limit=1&cursor=${encodeURIComponent(page1.json().nextCursor)}`, studentA.headers);
  assert.equal(page2.json().data.length, 1);
  assert.notEqual(page1.json().data[0].id, page2.json().data[0].id);

  // Student B cannot mark Student A's notification read
  const aNotifId = page1.json().data[0].id;
  assert.equal((await call('PATCH', `${notifUrl}/${aNotifId}/read`, studentB.headers, {})).statusCode, 404);

  // Student A marks one read, then read-all
  assert.equal((await call('PATCH', `${notifUrl}/${aNotifId}/read`, studentA.headers, {})).statusCode, 200);
  assert.equal((await call('GET', `${notifUrl}/unread-count`, studentA.headers)).json().count, 1);
  const readAllRes = await call('POST', `${notifUrl}/read-all`, studentA.headers, {});
  assert.equal(readAllRes.statusCode, 200);
  assert.equal(readAllRes.json().updatedCount, 1);
  assert.equal((await call('GET', `${notifUrl}/unread-count`, studentA.headers)).json().count, 0);
  // Student B's unread count is untouched
  assert.equal((await call('GET', `${notifUrl}/unread-count`, studentB.headers)).json().count, 1);

  // 10. Delete soft-deletes announcement and clears its notifications
  assert.equal((await call('DELETE', `${annUrl}/${batchAnn.id}`, instructor1.headers)).statusCode, 200);
  assert.equal((await call('GET', annUrl, studentA.headers)).json().data.length, 1);
  const { rows: afterDeleteNotifs } = await db.query(
    'SELECT id FROM notifications WHERE announcement_id = $1',
    [batchAnn.id]
  );
  assert.equal(afterDeleteNotifs.length, 0);

  // Also test cursor pagination on announcements (limit=1)
  const annPage1 = await call('GET', `${annUrl}?limit=1`, admin.headers);
  assert.equal(annPage1.statusCode, 200);
  assert.equal(annPage1.json().data.length, 1);
  assert.equal(annPage1.json().nextCursor, undefined);
});
