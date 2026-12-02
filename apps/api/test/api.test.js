const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { buildPostgresApp } = require('./helpers/postgres-app');

const base = '/api/v1';
const password = 'EducationTest123';

test('workspace, curriculum, grades, and media persist under real authorization', async (t) => {
  const { app, databaseClient, storage } = await buildPostgresApp(t);
  const call = (method, url, payload, headers) => app.inject({ method, url: base + url, payload, headers });
  const bearer = (login, tenantId) => ({ authorization: `Bearer ${login.accessToken}`, ...(tenantId && { 'x-tenant-id': tenantId }) });
  async function register(name, slug) {
    const email = `${slug}@example.test`;
    const result = await call('POST', '/public/auth/register', { email, password, name, slug });
    assert.equal(result.statusCode, 201, result.body);
    const login = await call('POST', '/public/auth/login', { email, password });
    assert.equal(login.statusCode, 200, login.body);
    return { ...login.json(), tenant: result.json().tenant };
  }

  assert.equal((await call('POST', '/public/auth/register', { email: 'invalid', name: 'Invalid', password })).statusCode, 400);
  const owner = await register('Owner', 'campus-owner');
  const student = await register('Student', 'other-campus');
  const ownerHeaders = bearer(owner, owner.tenant.id);
  const studentHeaders = bearer(student, owner.tenant.id);

  await t.test('requires authentication and provisions a workspace for the authenticated owner', async () => {
    assert.equal((await call('POST', '/internal/tenants', { name: 'Unauthenticated', slug: 'unauthenticated' })).statusCode, 401);
    const response = await call('POST', '/internal/tenants', {
      name: 'New Branch', slug: 'new-branch', ownerUserId: student.user.id
    }, ownerHeaders);
    assert.equal(response.statusCode, 201, response.body);
    assert.equal(response.json().data.membership.userId, owner.user.id);
    const matches = await databaseClient.query('SELECT count(*)::int AS count FROM organization_memberships');
    assert.equal(matches.rows[0].count, 3);
  });

  let course;
  let video;
  let quiz;
  let assignment;
  let batch;
  let coursePath;
  await t.test('creates and publishes a course, scopes its cohort, and persists lesson edits', async () => {
    const response = await call('POST', '/internal/academics/courses', { title: 'Engineering', code: 'ENG-101', visibility: 'PUBLIC' }, ownerHeaders);
    assert.equal(response.statusCode, 201, response.body);
    course = response.json().data;
    coursePath = '/internal/academics/courses/' + course.id;
    assert.equal((await call('PATCH', coursePath, { priceCents: 0 }, ownerHeaders)).statusCode, 200);
    assert.equal((await call('POST', coursePath + '/publish', {}, ownerHeaders)).statusCode, 200);
    const cohort = await call('POST', '/internal/academics/batches', { courseId: course.id, name: 'Section A', capacity: 20 }, ownerHeaders);
    assert.equal(cohort.statusCode, 201, cohort.body);
    batch = cohort.json().data;
    assert.equal((await call('GET', '/internal/academics/batches?courseId=' + course.id, undefined, ownerHeaders)).json().data[0].id, batch.id);
    async function createModule(payload) {
      const result = await call('POST', coursePath + '/modules', payload, ownerHeaders);
      assert.equal(result.statusCode, 201, result.body);
      return result.json().data;
    }
    video = await createModule({ title: 'Watch', contentType: 'VIDEO', order: 1 });
    quiz = await createModule({ title: 'Quiz', contentType: 'QUIZ', order: 2, quiz: {
      question: 'Choose one', options: [{ key: 'A', text: 'Correct' }, { key: 'B', text: 'Incorrect' }], correct: 'A', maxAttempts: 1
    } });
    assignment = await createModule({ title: 'Report', contentType: 'ASSIGNMENT', order: 3, quiz: {
      rubricCriteria: [{ id: 'analysis', name: 'Analysis', description: 'Strength of analysis', maxPoints: 10 }], passingScore: 80
    } });
    const temporary = await createModule({ title: 'Temporary', contentType: 'DOCUMENT', order: 4 });
    assert.equal((await call('PUT', coursePath + '/modules/' + video.id, { title: 'Revised video' }, ownerHeaders)).statusCode, 200);
    assert.equal((await call('DELETE', coursePath + '/modules/' + temporary.id, undefined, ownerHeaders)).statusCode, 200);
    const order = [assignment.id, quiz.id, video.id];
    assert.equal((await call('PATCH', coursePath + '/modules/order', { moduleIds: order }, ownerHeaders)).statusCode, 200);
    assert.deepEqual((await call('GET', coursePath + '/modules', undefined, ownerHeaders)).json().data.map(({ id }) => id), order);
    assert.equal((await call('GET', coursePath + '/modules', undefined, studentHeaders)).statusCode, 403);
    assert.equal((await call('POST', `/public/courses/${course.id}/self-enroll`, {}, bearer(student))).statusCode, 200);
  });

  const learning = '/internal/learning';
  await t.test('grants only enrolled students access and stores quiz and PDF grades', async () => {
    const lesson = (id) => ({ lessonModuleId: id });
    const complete = (id) => call('POST', learning + '/lessons/complete', lesson(id), studentHeaders);
    assert.equal((await complete(video.id)).statusCode, 200);
    assert.equal((await complete(assignment.id)).statusCode, 400);
    const notes = learning + '/lessons/' + video.id + '/notes';
    assert.equal((await call('PUT', notes, { content: 'Lecture notes' }, studentHeaders)).statusCode, 200);
    assert.equal((await call('GET', notes, undefined, studentHeaders)).json().data.content, 'Lecture notes');
    const bookmarks = learning + '/lessons/' + video.id + '/bookmarks';
    assert.equal((await call('POST', bookmarks, { timestampSeconds: 5, title: 'Key idea' }, studentHeaders)).statusCode, 201);
    assert.equal((await call('GET', bookmarks, undefined, studentHeaders)).json().data[0].title, 'Key idea');
    const modules = (await call('GET', coursePath + '/modules', undefined, studentHeaders)).json().data;
    assert.equal(modules.find(({ id }) => id === quiz.id).quiz.questions[0].options[0].correct, undefined);
    const start = await call('POST', learning + '/quizzes/start', lesson(quiz.id), studentHeaders);
    assert.equal(start.statusCode, 200, start.body);
    const attempt = start.json().data.id;
    const quizResult = await call('POST', learning + '/quizzes/submit', {
      ...lesson(quiz.id), attemptId: attempt, answers: { q_legacy_1: ['A'] }
    }, studentHeaders);
    assert.equal(quizResult.statusCode, 201, quizResult.body);
    assert.equal(quizResult.json().data.passed, true);
    assert.equal((await call('POST', learning + '/quizzes/start', lesson(quiz.id), studentHeaders)).statusCode, 400);

    const assignments = learning + '/assignments';
    const submitPath = assignments + '/' + assignment.id + '/submission?filename=report.pdf';
    const pdf = Buffer.from('%PDF-1.7\n%%EOF\n');
    const submit = (data) => call('POST', submitPath, data, { ...studentHeaders, 'content-type': 'application/pdf' });
    assert.equal((await submit(Buffer.from('Not a PDF'))).statusCode, 400);
    const submission = await submit(pdf);
    assert.equal(submission.statusCode, 201, submission.body);
    const receipt = submission.json().data;
    const file = await app.inject({ url: receipt.fileUrl, headers: studentHeaders });
    assert.deepEqual(file.rawPayload, pdf);
    assert.equal(file.headers['cache-control'], 'private, no-store');
    assert.equal((await app.inject({ url: receipt.fileUrl, headers: bearer(student, student.tenant.id) })).statusCode, 404);
    const queue = assignments + '/courses/' + course.id + '/submissions';
    assert.equal((await call('GET', queue, undefined, studentHeaders)).statusCode, 404);
    assert.equal((await call('GET', queue, undefined, ownerHeaders)).json().data[0].rubricCriteria[0].id, 'analysis');
    const gradePath = assignments + '/submissions/' + receipt.id + '/grade';
    const grade = await call('PATCH', gradePath, { status: 'GRADED', rubricScores: { analysis: 8 } }, ownerHeaders);
    assert.equal(grade.statusCode, 200, grade.body);
    assert.equal(grade.json().data.percentage, 80);
    const progress = await call('GET', learning + '/courses/' + course.id + '/progress', undefined, studentHeaders);
    assert.equal(progress.json().data.progressPercent, 100);
    const stored = await databaseClient.query('SELECT progress_percentage FROM enrollments WHERE course_id = $1', [course.id]);
    assert.equal(stored.rows[0].progress_percentage, 100);
  });

  await t.test('checks upload metadata before confirming and queues each transcode once', async () => {
    const request = { filename: 'lecture.mp4', mimeType: 'video/mp4', sizeBytes: 16 };
    const denied = await call('POST', '/internal/media/presign', request, studentHeaders);
    assert.equal(denied.statusCode, 403);
    const presign = await call('POST', '/internal/media/presign', request, ownerHeaders);
    assert.equal(presign.statusCode, 201, presign.body);
    const { id, storageKey } = presign.json().data;
    const confirm = () => call('POST', '/internal/media/confirm', { mediaAssetId: id }, ownerHeaders);
    assert.equal((await confirm()).statusCode, 400);
    await storage.upload(storageKey, Buffer.alloc(request.sizeBytes), request.mimeType);
    assert.equal((await confirm()).statusCode, 200);
    assert.equal((await confirm()).statusCode, 200);
    const jobs = await databaseClient.query('SELECT count(*)::int AS count FROM outbox_events WHERE aggregate_id = $1', [id]);
    assert.equal(jobs.rows[0].count, 1);
  });

  await t.test('recovers stalled jobs and ignores acknowledgments from expired attempts', async () => {
    const { PostgresQueueProvider } = require('../../../packages/infrastructure/queue/src/PostgresQueueProvider');
    const queue = new PostgresQueueProvider(databaseClient);
    const id = randomUUID();
    await queue.enqueue('test.job', {}, { id, maxAttempts: 2 });
    const [first] = await queue.dequeue();
    assert.equal(await queue.renewLease(id, first.attempts), true);
    await databaseClient.query("UPDATE jobs SET lease_until = NOW() - INTERVAL '1 minute' WHERE id = $1", [id]);
    assert.equal(await queue.reapStalled(), 1);
    const [second] = await queue.dequeue();
    assert.equal(second.attempts, 2);
    assert.equal(await queue.ack(id, first.attempts), null);
    await databaseClient.query("UPDATE jobs SET lease_until = NOW() - INTERVAL '1 minute' WHERE id = $1", [id]);
    assert.equal(await queue.reapStalled(), 1);
    assert.equal((await databaseClient.query('SELECT status FROM jobs WHERE id = $1', [id])).rows[0].status, 'DEAD_LETTER');
  });
});
