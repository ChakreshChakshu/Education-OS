const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPostgresApp } = require('./helpers/postgres-app');

test('Tenant Public Storefront API Flow', async (t) => {
  const { app, container, databaseClient } = await buildPostgresApp(t);
  const tenantRepo = container.resolve('TenantRepository');
  const courseRepo = container.resolve('CourseRepository');
  const moduleRepo = container.resolve('LessonModuleRepository');

  const { Tenant, TenantSlug } = require('../src/bootstrap/domain-bridge').identityDomain.domain;
  const { Course, CourseCode } = require('../src/bootstrap/domain-bridge').academicsDomain.domain;
  const { LessonModule } = require('../src/bootstrap/domain-bridge').learningDomain.domain;

  const testSlugStr = `storefront-test-${Date.now()}`;
  const slugVo = TenantSlug.create(testSlugStr).getValue();
  const tenant = Tenant.create({
    name: 'Apollo Technical Academy',
    slug: slugVo,
    status: 'ACTIVE',
    settingsJson: {
      branding: { tagline: 'Leading the frontier of space engineering', primaryColor: '#0ea5e9' }
    }
  }).getValue();
  await tenantRepo.save(tenant);

  // 1. Test GET /storefront/:slug
  await t.test('GET /storefront/:slug returns tenant profile', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/public/storefront/${testSlugStr}`
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.success, true);
    assert.equal(body.tenant.name, 'Apollo Technical Academy');
    assert.equal(body.tenant.branding.tagline, 'Leading the frontier of space engineering');
  });

  // 2. Create courses for tenant and test GET /storefront/:slug/courses
  const courseCode = CourseCode.create(`APOLLO-${Math.floor(100 + Math.random() * 900)}`).getValue();
  const course = Course.create({
    tenantId: tenant.id,
    title: 'Orbital Mechanics 101',
    code: courseCode,
    shortDescription: 'Foundations of orbital trajectories and rocket propulsion.',
    level: 'BEGINNER',
    visibility: 'PUBLIC',
    priceCents: 0,
    status: 'PUBLISHED'
  }).getValue();
  await courseRepo.save(course);

  // Create preview lesson module
  const lessonModule = LessonModule.create({
    courseId: course.id,
    title: 'Introduction to Keplerian Orbits',
    contentType: 'VIDEO',
    contentUrl: 'https://cdn.educationos.dev/demo/kepler.m3u8',
    order: 1,
    status: 'PUBLISHED'
  }).getValue();
  await moduleRepo.save(lessonModule);

  await t.test('GET /storefront/:slug/courses lists public courses', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/public/storefront/${testSlugStr}/courses`
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.success, true);
    assert.ok(body.courses.length >= 1);
    const found = body.courses.find((c) => c.id === course.id);
    assert.ok(found);
    assert.equal(found.title, 'Orbital Mechanics 101');
  });

  // 3. Test GET /storefront/:slug/courses/:courseId
  await t.test('GET /storefront/:slug/courses/:courseId returns curriculum & preview module', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/public/storefront/${testSlugStr}/courses/${course.id}`
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.success, true);
    assert.equal(body.course.title, 'Orbital Mechanics 101');
    assert.ok(body.course.modules.length >= 1);
    assert.equal(body.course.modules[0].isPreview, true);
    assert.equal(body.course.modules[0].contentUrl, 'https://cdn.educationos.dev/demo/kepler.m3u8');
  });

  await t.test('resolves a published course by its normalized slug in the same storefront', async () => {
    const url = `/api/v1/public/storefront/${testSlugStr}/courses/${course.slug.toUpperCase()}`;
    const response = await app.inject(url);
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().course.id, course.id);
  });

  // 4. Test POST /storefront/:slug/enroll
  await t.test('POST /storefront/:slug/enroll provisions student and enrolls', async () => {
    const studentEmail = `student_${Date.now()}@example.org`;
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/public/storefront/${testSlugStr}/enroll`,
      payload: {
        courseId: course.id,
        email: studentEmail,
        name: 'Neil Armstrong'
      }
    });
    assert.equal(res.statusCode, 202);
    const body = JSON.parse(res.payload);
    assert.equal(body.success, true);
    assert.equal(body.enrollment, undefined);
    const { rows } = await databaseClient.query("SELECT status FROM enrollments WHERE course_id = $1", [course.id]);
    assert.equal(rows[0].status, "ACTIVE");
  });
});
