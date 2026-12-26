const { requireFreePublicCourse } = require('../courseAvailability');
const { mediaUrlsForCourse } = require('../../mediaAccess');
const { learningDomain } = require('../../../bootstrap/domain-bridge');
const { studentQuiz, ScoringService } = learningDomain.application;
const { requireActiveEnrollment } = require('../courseEnrollment');
const liveClassRoutes = require('./liveClasses');
const { queueEnrollmentInvitation, serializeEnrollment } = require('../enrollmentInvitation');
const { randomUUID } = require('crypto');
const { authorize } = require('../../../middleware/authorize');
const {
  requireTenant,
  checkPermission,
  assertPermission,
  getUserId,
  isDevAuthBypassEnabled
} = require('../../../middleware/tenantScope');

async function academicsRoutes(fastify, options) {
  const container = options.container;
  await fastify.register(liveClassRoutes, { prefix: '/courses/:courseId/live-classes', container });

  const assertSameTenant = (request, reply, resourceTenantId) => {
    if (isDevAuthBypassEnabled() || !request.tenantId) {
      return true;
    }
    if (resourceTenantId && resourceTenantId !== request.tenantId) {
      reply.status(404).send({ success: false, error: 'Resource not found' });
      return false;
    }
    return true;
  };

  fastify.get('/courses', { preHandler: authorize('course.read') }, async (request, reply) => {
    const courseRepo = container.resolve('CourseRepository');
    const tenantId = request.tenantId;
    if (!tenantId && !isDevAuthBypassEnabled()) {
      return reply.status(400).send({
        success: false,
        error: 'No active tenant workspace found for this account.'
      });
    }
    const courses = await courseRepo.findByTenantId(tenantId);
    return reply.send({
      success: true,
      data: courses.map((c) => ({
        id: c.id,
        tenantId: c.tenantId,
        organizationId: c.organizationId,
        title: c.title,
        code: c.code.value,
        slug: c.slug,
        shortDescription: c.shortDescription,
        description: c.description,
        thumbnailFileId: c.thumbnailFileId,
        thumbnailUrl: c.thumbnailUrl,
        level: c.level,
        language: c.language,
        visibility: c.visibility,
        priceCents: c.priceCents,
        credits: c.credits,
        status: c.status,
        createdAt: c.createdAt
      }))
    });
  });

  const courseIdSchema = { type: 'object', required: ['id'], properties: { id: { type: 'string', format: 'uuid' } } };
  const moduleParamsSchema = { type: 'object', required: ['id', 'moduleId'], properties: {
    id: { type: 'string', format: 'uuid' }, moduleId: { type: 'string', format: 'uuid' }
  } };
  const isUuid = (str) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);

  fastify.get('/courses/:id', { preHandler: authorize('course.read'), schema: { params: courseIdSchema } }, async (request, reply) => {
    if (!isUuid(request.params.id)) {
      return reply.status(404).send({ success: false, error: 'Course not found' });
    }
    const courseRepo = container.resolve('CourseRepository');
    const course = await courseRepo.findById(request.params.id);
    if (!course) {
      return reply.status(404).send({ success: false, error: 'Course not found' });
    }
    if (!assertSameTenant(request, reply, course.tenantId)) {
      return;
    }
    return reply.send({
      success: true,
      data: {
        id: course.id,
        tenantId: course.tenantId,
        organizationId: course.organizationId,
        title: course.title,
        code: course.code.value,
        slug: course.slug,
        shortDescription: course.shortDescription,
        description: course.description,
        thumbnailFileId: course.thumbnailFileId,
        thumbnailUrl: course.thumbnailUrl,
        level: course.level,
        language: course.language,
        visibility: course.visibility,
        priceCents: course.priceCents,
        credits: course.credits,
        status: course.status,
        createdAt: course.createdAt
      }
    });
  });

  fastify.post(
    '/courses',
    {
      preHandler: authorize('course.create'),
      schema: {
        body: {
          type: 'object',
          required: ['title', 'code'],
          properties: {
            tenantId: { type: ['string', 'null'] },
            organizationId: { type: ['string', 'null'], format: 'uuid' },
            title: { type: 'string', minLength: 1 },
            code: { type: 'string', minLength: 1 },
            slug: { type: ['string', 'null'] },
            shortDescription: { type: ['string', 'null'] },
            description: { type: ['string', 'null'] },
            thumbnailFileId: { type: ['string', 'null'], format: 'uuid' },
            level: { type: 'string', enum: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'ALL_LEVELS'] },
            language: { type: 'string' },
            visibility: { type: 'string', enum: ['PUBLIC', 'PRIVATE', 'UNLISTED'] },
            credits: { type: 'integer', minimum: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }

      const tenantId = request.tenantId;
      if (!isUuid(tenantId)) {
        return reply.status(400).send({
          success: false,
          error: 'Valid tenantId is required to create a course.'
        });
      }

      const payload = {
        ...request.body,
        tenantId,
        organizationId: isUuid(request.body.organizationId) ? request.body.organizationId : null,
        thumbnailFileId: isUuid(request.body.thumbnailFileId) ? request.body.thumbnailFileId : null,
        slug: request.body.slug || null,
        shortDescription: request.body.shortDescription || null,
        description: request.body.description || null
      };

      const useCase = container.resolve('CreateCourseUseCase');
      const result = await useCase.execute(payload);

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(201).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  const assertCoursePermission = async (request, reply, course, permissionKey = 'lesson.publish', message = 'Course editing permission required.') => {
    if (isDevAuthBypassEnabled()) return true;
    const allowed = await container.resolve('RoleAssignmentRepository').hasPermission({
      userId: getUserId(request),
      tenantId: course.tenantId,
      organizationId: course.organizationId,
      permissionKey
    });
    if (!allowed) {
      reply.code(403).send({ success: false, error: message });
      return false;
    }
    return true;
  };

  async function changeCourse(request, reply, update) {
    const repository = container.resolve('CourseRepository');
    const course = await repository.findById(request.params.id);
    if (!course) return reply.code(404).send({ success: false, error: 'Course not found.' });
    if (!assertSameTenant(request, reply, course.tenantId)) return;
    if (!(await assertCoursePermission(request, reply, course, 'course.update', 'You cannot manage this course.'))) return;
    const result = update(course);
    if (result.isFailure) return reply.code(400).send({ success: false, error: result.error });
    await repository.save(course);
    return reply.send({ success: true, data: {
      title: course.title, description: course.description, status: course.status,
      visibility: course.visibility, priceCents: course.priceCents
    } });
  }

  fastify.patch('/courses/:id', {
    preHandler: authorize('course.update'),
    schema: {
      params: courseIdSchema,
      body: {
        type: 'object',
        properties: {
          title: { type: 'string', minLength: 1, maxLength: 255 },
          description: { type: 'string' },
          visibility: { type: 'string', enum: ['PUBLIC', 'PRIVATE', 'UNLISTED'] },
          priceCents: { type: 'integer', minimum: 0, maximum: 2147483647 }
        }
      }
    }
  }, (request, reply) => changeCourse(request, reply, (course) => course.updateSettings(request.body)));

  fastify.post('/courses/:id/publish', {
    preHandler: authorize('course.update'),
    schema: { params: courseIdSchema }
  }, (request, reply) => changeCourse(request, reply, (course) => course.publish()));

  fastify.get('/courses/:id/modules', { preHandler: authorize('lesson.read'), schema: { params: courseIdSchema } }, async (request, reply) => {
    if (!isUuid(request.params.id)) {
      return reply.send({ success: true, data: [] });
    }
    const courseRepo = container.resolve('CourseRepository');
    const course = await courseRepo.findById(request.params.id);
    if (!course) {
      return reply.status(404).send({ success: false, error: 'Course not found' });
    }
    if (!assertSameTenant(request, reply, course.tenantId)) {
      return;
    }
    const userId = getUserId(request);
    const canPublish = isDevAuthBypassEnabled() || await container.resolve('RoleAssignmentRepository').hasPermission({
      userId,
      tenantId: course.tenantId,
      organizationId: course.organizationId,
      permissionKey: 'lesson.publish'
    });
    if (!canPublish && !(await requireActiveEnrollment(request, reply, container, userId, course.id))) {
      return;
    }
    const moduleRepo = container.resolve('LessonModuleRepository');
    const modules = await moduleRepo.findByCourseId(request.params.id);
    const mediaUrls = await mediaUrlsForCourse(container.resolve('DatabaseClient'), course.tenantId,
      modules.flatMap((module) => [module.contentUrl, module.props?.hlsUrl, module.quiz?.templatePdfUrl]).filter(Boolean));
    return reply.send({
      success: true,
      data: modules.map((m) => {
        const contentUrl = mediaUrls.get(m.contentUrl) || m.contentUrl;
        const storedHlsUrl = m.props?.hlsUrl;
        const hlsUrl = contentUrl?.includes('.m3u8') ? contentUrl : mediaUrls.get(storedHlsUrl) || storedHlsUrl || null;
        let quiz = m.contentType === 'QUIZ' && !canPublish ? studentQuiz(m.quiz) : m.quiz || null;
        if (quiz && mediaUrls.has(quiz.templatePdfUrl)) {
          quiz = { ...quiz, templatePdfUrl: mediaUrls.get(quiz.templatePdfUrl) };
        }
        return {
          id: m.id,
          courseId: m.courseId,
          title: m.title,
          contentType: m.contentType,
          contentUrl,
          hlsUrl,
          isPreview: m.props?.isPreview === true,
          order: m.order,
          status: m.status,
          quiz
        };
      })
    });
  });

  const moduleBodyProperties = {
    title: { type: 'string', minLength: 1, maxLength: 300 },
    contentType: { type: 'string', enum: ['VIDEO', 'DOCUMENT', 'QUIZ', 'ASSIGNMENT', 'LIVE'] },
    contentUrl: { type: ['string', 'null'], maxLength: 2048 },
    hlsUrl: { type: ['string', 'null'], maxLength: 2048 },
    isPreview: { type: 'boolean' },
    order: { type: 'integer', minimum: 0, maximum: 10000 },
    status: { type: 'string', enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] },
    quiz: { type: ['object', 'null'] }
  };

  fastify.post(
    '/courses/:id/modules',
    {
      preHandler: authorize('lesson.publish'),
      schema: {
        params: courseIdSchema,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: moduleBodyProperties
        }
      }
    },
    async (request, reply) => {
    const moduleRepo = container.resolve('LessonModuleRepository');
    const courseRepo = container.resolve('CourseRepository');
    const gradeItemRepo = container.resolve('GradeItemRepository');
    const { title, contentType, contentUrl, hlsUrl, isPreview, order, quiz } = request.body || {};

    const course = await courseRepo.findById(request.params.id);
    if (!course) {
      return reply.status(404).send({ success: false, error: 'Cannot create module for non-existent course' });
    }
    if (!assertSameTenant(request, reply, course.tenantId)) {
      return;
    }
    if (!(await assertCoursePermission(request, reply, course, 'lesson.publish'))) {
      return;
    }

    const moduleId = randomUUID();

    const newModule = {
      id: moduleId,
      courseId: request.params.id,
      title: title || 'Untitled Lesson Module',
      contentType: contentType || 'VIDEO',
      contentUrl: contentUrl || '',
      order: order || 1,
      status: 'PUBLISHED',
      quiz: quiz || null,
      props: { createdAt: new Date(), hlsUrl: hlsUrl || null, isPreview: isPreview === true }
    };

    await moduleRepo.save(newModule);

    let gradeItem = null;
    if (newModule.contentType === 'QUIZ') {
      const giConfig = ScoringService.extractGradeItemConfigFromQuiz(newModule.title, newModule.quiz || {});
      gradeItem = await gradeItemRepo.upsertFromSource({
        tenantId: course.tenantId,
        organizationId: course.organizationId || null,
        courseId: course.id,
        itemType: 'quiz',
        sourceRefType: 'lesson_module',
        sourceRefId: moduleId,
        ...giConfig
      });
    }

    return reply.status(201).send({
      success: true,
      data: {
        ...newModule,
        hlsUrl: hlsUrl || null,
        gradeItem
      }
    });
  });

  fastify.patch('/courses/:id/modules/order', {
    preHandler: authorize('lesson.publish'),
    schema: {
      params: courseIdSchema,
      body: { type: 'object', required: ['moduleIds'], properties: {
        moduleIds: { type: 'array', minItems: 1, maxItems: 1000, uniqueItems: true,
          items: { type: 'string', format: 'uuid' } }
      } }
    }
  }, async (request, reply) => {
    const course = await container.resolve('CourseRepository').findById(request.params.id);
    if (!course) return reply.code(404).send({ success: false, error: 'Course not found.' });
    if (!assertSameTenant(request, reply, course.tenantId)) return;
    if (!(await assertCoursePermission(request, reply, course, 'lesson.publish'))) return;

    const order = request.body.moduleIds;
    const result = await container.resolve('DatabaseClient').transaction(async (client) => {
      const { rows: [locked] } = await client.query(
        'SELECT id FROM courses WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE',
        [course.id, course.tenantId]
      );
      if (!locked) return false;
      const { rows } = await client.query('SELECT id FROM lesson_modules WHERE course_id = $1 AND deleted_at IS NULL FOR UPDATE', [course.id]);
      const moduleIds = new Set(rows.map((row) => row.id));
      if (moduleIds.size !== order.length || !order.every((id) => moduleIds.has(id))) return false;
      await client.query(`
        UPDATE lesson_modules m SET order_index = incoming.position::integer, updated_at = NOW()
        FROM unnest($2::uuid[]) WITH ORDINALITY AS incoming(id, position)
        WHERE m.course_id = $1 AND m.id = incoming.id AND m.deleted_at IS NULL`,
      [course.id, order]);
      return true;
    });
    if (!result) return reply.code(409).send({ success: false, error: 'The curriculum changed. Reload it before reordering.' });
    return { success: true };
  });

  fastify.put(
    '/courses/:id/modules/:moduleId',
    {
      preHandler: authorize('lesson.publish'),
      schema: {
        params: moduleParamsSchema,
        body: {
          type: 'object',
          additionalProperties: false,
          properties: moduleBodyProperties
        }
      }
    },
    async (request, reply) => {
    const moduleRepo = container.resolve('LessonModuleRepository');
    const courseRepo = container.resolve('CourseRepository');
    const gradeItemRepo = container.resolve('GradeItemRepository');
    const { moduleId, id: courseId } = request.params;
    const { title, contentType, contentUrl, hlsUrl, isPreview, order, quiz, status } = request.body || {};

    const existing = await moduleRepo.findById(moduleId);
    if (!existing || existing.courseId !== courseId) {
      return reply.status(404).send({ success: false, error: 'Lesson module not found' });
    }

    const course = await courseRepo.findById(courseId);
    if (!course || !assertSameTenant(request, reply, course.tenantId)) {
      return;
    }
    if (!(await assertCoursePermission(request, reply, course, 'lesson.publish'))) {
      return;
    }

    const updatedModule = {
      id: moduleId,
      courseId,
      title: title !== undefined ? title : existing.title,
      contentType: contentType !== undefined ? contentType : existing.contentType,
      contentUrl: contentUrl !== undefined ? contentUrl : existing.contentUrl,
      order: order !== undefined ? order : existing.order,
      status: status !== undefined ? status : existing.status,
      quiz: quiz !== undefined ? quiz : existing.quiz,
      props: {
        ...(existing.props || {}),
        updatedAt: new Date(),
        hlsUrl: hlsUrl !== undefined ? hlsUrl : (existing.props?.hlsUrl || null),
        isPreview: typeof isPreview === 'boolean' ? isPreview : existing.props?.isPreview === true
      }
    };

    await moduleRepo.save(updatedModule);

    let gradeItem = null;
    if (updatedModule.contentType === 'QUIZ') {
      const giConfig = ScoringService.extractGradeItemConfigFromQuiz(
        updatedModule.title,
        updatedModule.quiz || {}
      );
      gradeItem = await gradeItemRepo.upsertFromSource({
        tenantId: course.tenantId,
        organizationId: course.organizationId || null,
        courseId: course.id,
        itemType: 'quiz',
        sourceRefType: 'lesson_module',
        sourceRefId: moduleId,
        ...giConfig
      });
    }

    return reply.send({
      success: true,
      data: {
        ...updatedModule,
        gradeItem
      }
    });
  });

  fastify.delete('/courses/:id/modules/:moduleId', { preHandler: authorize('lesson.publish'), schema: { params: moduleParamsSchema } }, async (request, reply) => {
    const moduleRepo = container.resolve('LessonModuleRepository');
    const courseRepo = container.resolve('CourseRepository');
    const gradeItemRepo = container.resolve('GradeItemRepository');
    const { moduleId, id: courseId } = request.params;

    const existing = await moduleRepo.findById(moduleId);
    if (!existing || existing.courseId !== courseId) {
      return reply.status(404).send({ success: false, error: 'Lesson module not found' });
    }

    const course = await courseRepo.findById(courseId);
    if (!course || !assertSameTenant(request, reply, course.tenantId)) {
      return;
    }
    if (!(await assertCoursePermission(request, reply, course, 'lesson.publish'))) {
      return;
    }

    await moduleRepo.delete(moduleId);
    if (existing.contentType === 'QUIZ') {
      await gradeItemRepo.setActiveBySource('lesson_module', moduleId, false);
    }

    return reply.send({
      success: true,
      data: { id: moduleId, message: 'Lesson module deleted successfully' }
    });
  });

  fastify.get('/batches', {
    preHandler: authorize('course.read'),
    schema: { querystring: { type: 'object', properties: { courseId: { type: 'string', format: 'uuid' } } } }
  }, async (request, reply) => {
    const batchRepo = container.resolve('BatchRepository');
    const courseRepo = container.resolve('CourseRepository');
    const courseId = request.query.courseId;
    if (courseId) {
      const course = await courseRepo.findById(courseId);
      if (!course) {
        return reply.status(404).send({ success: false, error: 'Course not found' });
      }
      if (!assertSameTenant(request, reply, course.tenantId)) {
        return;
      }
    }
    const batches = courseId ? await batchRepo.findByCourseId(courseId) : [];
    return reply.send({
      success: true,
      data: batches.map((b) => ({
        id: b.id,
        courseId: b.courseId,
        name: b.name,
        term: b.term ? (typeof b.term === 'object' ? b.term.value : b.term) : null,
        capacity: b.capacity,
        status: b.status
      }))
    });
  });

  fastify.post(
    '/batches',
    {
      preHandler: authorize('lesson.publish'),
      schema: {
        body: {
          type: 'object',
          required: ['courseId', 'name'],
          properties: {
            courseId: { type: 'string', format: 'uuid' },
            name: { type: 'string', minLength: 1 },
            term: { type: 'string' },
            capacity: { type: 'integer', minimum: 1 }
          }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }
      const courseRepo = container.resolve('CourseRepository');
      const course = await courseRepo.findById(request.body.courseId);
      if (!course) {
        return reply.status(404).send({ success: false, error: 'Course not found' });
      }
      if (!assertSameTenant(request, reply, course.tenantId)) {
        return;
      }

      const useCase = container.resolve('CreateBatchUseCase');
      const result = await useCase.execute(request.body);
      if (result.isFailure) {
        return reply.status(400).send({ success: false, error: result.error });
      }
      return reply.status(201).send({ success: true, data: result.getValue() });
    }
  );

  fastify.get('/enrollments', {
    preHandler: authorize('course.read'),
    schema: { querystring: { type: 'object', properties: {
      courseId: { type: 'string', format: 'uuid' },
      batchId: { type: 'string', format: 'uuid' },
      studentUserId: { type: 'string', format: 'uuid' },
      status: { type: 'string', enum: ['ACTIVE', 'COMPLETED', 'DROPPED', 'SUSPENDED'] },
      search: { type: 'string', maxLength: 255 }
    } } }
  }, async (request, reply) => {
    if (!requireTenant(request, reply)) {
      return;
    }

    const tenantId = request.tenantId;
    const { courseId, batchId, status, search } = request.query;
    let { studentUserId } = request.query;

    const canManageEnrollments = await checkPermission(request, 'course.update');
    if (!canManageEnrollments) {
      studentUserId = getUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }
    }

    const useCase = container.resolve('GetTenantEnrollmentsUseCase');
    const result = await useCase.execute({
      tenantId,
      courseId,
      batchId,
      status,
      search,
      studentUserId
    });

    if (result.isFailure) {
      return reply.status(400).send({ success: false, error: result.error });
    }

    const enrollments = result.getValue();
    return reply.send({
      success: true,
      data: enrollments.map((e) => ({
        id: e.id,
        tenantId: e.tenantId,
        studentUserId: e.studentUserId,
        studentName: e.studentName || 'Student',
        studentEmail: e.studentEmail || '',
        courseId: e.courseId,
        courseTitle: e.courseTitle || 'Course',
        courseCode: e.courseCode || '',
        batchId: e.batchId,
        batchName: e.batchName || 'General Cohort',
        status: e.status,
        progressPercentage: e.progressPercentage,
        enrolledAt: e.enrolledAt,
        updatedAt: e.updatedAt
      }))
    });
  });

  async function assertCourseBatch(reply, courseId, batchId) {
    if (!batchId) return true;
    const batch = await container.resolve('BatchRepository').findById(batchId);
    if (batch?.courseId === courseId) return true;
    reply.code(400).send({ success: false, error: 'The selected batch does not belong to this course.' });
    return false;
  }

  fastify.post(
    '/enrollments',
    {
      schema: {
        body: {
          type: 'object',
          required: ['courseId'],
          properties: {
            tenantId: { type: ['string', 'null'] },
            studentUserId: { type: ['string', 'null'], format: 'uuid' },
            studentEmail: { type: ['string', 'null'] },
            studentName: { type: ['string', 'null'] },
            courseId: { type: 'string', format: 'uuid' },
            batchId: { type: ['string', 'null'], format: 'uuid' }
          }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }

      const tenantId = request.tenantId;

      const isSelfEnrollment = !request.body.studentUserId && !request.body.studentEmail;

      if (!isSelfEnrollment) {
        if (!(await assertPermission(request, reply, 'course.update'))) {
          return;
        }
      }

      const callerUserId = getUserId(request);
      const studentUserId = isSelfEnrollment ? callerUserId : request.body.studentUserId;
      const studentEmail = request.body.studentEmail || (isSelfEnrollment ? request.user?.email : null);
      const studentName = request.body.studentName || (isSelfEnrollment ? request.user?.name : null);

      if (isSelfEnrollment && !studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const courseRepo = container.resolve('CourseRepository');
      const course = await courseRepo.findById(request.body.courseId);
      if (!course) {
        return reply.status(404).send({ success: false, error: 'Course not found' });
      }
      if (!assertSameTenant(request, reply, course.tenantId)) {
        return;
      }

      if (isSelfEnrollment && !(await requireFreePublicCourse(container, reply, course))) return;
      if (!isSelfEnrollment && !(await assertCourseBatch(reply, course.id, request.body.batchId))) return;

      const useCase = container.resolve('EnrollStudentUseCase');
      const result = await useCase.execute({
        tenantId,
        studentUserId,
        studentEmail,
        studentName,
        courseId: request.body.courseId,
        batchId: isSelfEnrollment ? null : request.body.batchId,
        idempotent: isSelfEnrollment
      });

      if (result.isFailure) {
        return reply.status(400).send({ success: false, error: result.error });
      }

      const enrollment = result.getValue();
      const invitationQueued = await queueEnrollmentInvitation({ container, request, enrollment, course });

      return reply.status(201).send({
        success: true,
        data: serializeEnrollment(enrollment),
        invitationQueued
      });
    }
  );

  fastify.patch(
    '/enrollments/:id',
    {
      preHandler: authorize('course.update'),
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', format: 'uuid' } }
        },
        body: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ACTIVE', 'COMPLETED', 'DROPPED', 'SUSPENDED'] },
            batchId: { type: ['string', 'null'], format: 'uuid' },
            progressPercentage: { type: 'number', minimum: 0, maximum: 100 }
          }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }
      const enrollmentRepo = container.resolve('EnrollmentRepository');
      const existing = await enrollmentRepo.findById(request.params.id);
      if (!existing) {
        return reply.status(404).send({ success: false, error: 'Enrollment not found' });
      }
      if (!assertSameTenant(request, reply, existing.tenantId)) {
        return;
      }

      if (!(await assertCourseBatch(reply, existing.courseId, request.body.batchId))) return;

      const useCase = container.resolve('UpdateEnrollmentStatusUseCase');
      const result = await useCase.execute({
        enrollmentId: request.params.id,
        status: request.body.status,
        batchId: request.body.batchId,
        progressPercentage: request.body.progressPercentage
      });

      if (result.isFailure) {
        return reply.status(400).send({ success: false, error: result.error });
      }

      return reply.send({
        success: true,
        data: result.getValue()
      });
    }
  );

  fastify.delete(
    '/enrollments/:id',
    {
      preHandler: authorize('course.update'),
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', format: 'uuid' } }
        }
      }
    },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }
      const repo = container.resolve('EnrollmentRepository');
      const existing = await repo.findById(request.params.id);
      if (!existing) {
        return reply.status(404).send({ success: false, error: 'Enrollment not found' });
      }
      if (!assertSameTenant(request, reply, existing.tenantId)) {
        return;
      }
      await repo.delete(request.params.id);
      return reply.send({ success: true, message: 'Enrollment deleted successfully' });
    }
  );

  fastify.get('/analytics', { preHandler: authorize('tenant.manage') }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const db = container.resolve('DatabaseClient');
    const tenantId = request.tenantId;

    const [courseStats, quizStats, assignmentStats, liveStats, breakdown, trend] = await Promise.all([
      db.query(
        `SELECT
           COUNT(DISTINCT c.id)::int AS total_courses,
           COUNT(DISTINCT c.id) FILTER (WHERE c.status IN ('PUBLISHED', 'ACTIVE'))::int AS published_courses,
           COUNT(e.id) FILTER (WHERE e.status = 'ACTIVE')::int AS active_enrollments,
           COUNT(e.id) FILTER (WHERE e.status = 'COMPLETED')::int AS completed_enrollments,
           COUNT(e.id) FILTER (WHERE e.status = 'DROPPED')::int AS dropped_enrollments,
           COUNT(e.id) FILTER (WHERE e.status = 'SUSPENDED')::int AS suspended_enrollments,
           COALESCE(ROUND(AVG(e.progress_percentage) FILTER (WHERE e.status IN ('ACTIVE', 'COMPLETED'))), 0)::int AS avg_progress
         FROM courses c
         LEFT JOIN enrollments e ON e.course_id = c.id
         WHERE c.tenant_id = $1 AND c.deleted_at IS NULL`,
        [tenantId]
      ),
      db.query(
        `SELECT
           COUNT(*)::int AS total_submissions,
           COUNT(*) FILTER (WHERE qs.passed)::int AS passed_submissions
         FROM quiz_submissions qs
         JOIN lesson_modules lm ON lm.id = qs.lesson_module_id AND lm.deleted_at IS NULL
         JOIN courses c ON c.id = lm.course_id AND c.deleted_at IS NULL
         WHERE c.tenant_id = $1`,
        [tenantId]
      ),
      db.query(
        `SELECT COUNT(*)::int AS pending_grading
         FROM assignment_submissions s
         JOIN lesson_modules lm ON lm.id = s.lesson_module_id AND lm.deleted_at IS NULL
         JOIN courses c ON c.id = lm.course_id AND c.deleted_at IS NULL
         WHERE c.tenant_id = $1 AND s.status = 'PENDING_REVIEW'`,
        [tenantId]
      ),
      db.query(
        `SELECT COUNT(*)::int AS upcoming_live_classes
         FROM live_classes lc
         JOIN batches b ON b.id = lc.batch_id AND b.deleted_at IS NULL AND b.status = 'ACTIVE'
         JOIN courses c ON c.id = b.course_id AND c.deleted_at IS NULL
         WHERE c.tenant_id = $1 AND lc.cancelled_at IS NULL AND lc.ends_at > NOW()`,
        [tenantId]
      ),
      db.query(
        `SELECT
           c.id, c.title, c.code, c.status, c.visibility,
           COUNT(e.id) FILTER (WHERE e.status = 'ACTIVE')::int AS active_count,
           COUNT(e.id) FILTER (WHERE e.status = 'COMPLETED')::int AS completed_count,
           COALESCE(ROUND(AVG(e.progress_percentage) FILTER (WHERE e.status IN ('ACTIVE', 'COMPLETED'))), 0)::int AS avg_progress,
           (SELECT COUNT(*)::int
            FROM assignment_submissions s
            JOIN lesson_modules lm ON lm.id = s.lesson_module_id AND lm.deleted_at IS NULL
            WHERE lm.course_id = c.id AND s.status = 'PENDING_REVIEW') AS pending_grading
         FROM courses c
         LEFT JOIN enrollments e ON e.course_id = c.id
         WHERE c.tenant_id = $1 AND c.deleted_at IS NULL
         GROUP BY c.id
         ORDER BY active_count DESC, c.created_at DESC`,
        [tenantId]
      ),
      db.query(
        `WITH days AS (
           SELECT generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day')::date AS day
         )
         SELECT to_char(d.day, 'Mon DD') AS label,
                d.day::text AS date,
                COUNT(e.id)::int AS count
         FROM days d
         LEFT JOIN enrollments e
           ON e.tenant_id = $1
          AND e.enrolled_at::date = d.day
         GROUP BY d.day
         ORDER BY d.day ASC`,
        [tenantId]
      )
    ]);

    const summaryRow = courseStats.rows[0] || {};
    const quizRow = quizStats.rows[0] || { total_submissions: 0, passed_submissions: 0 };
    const quizPassRate = quizRow.total_submissions > 0
      ? Math.round((quizRow.passed_submissions / quizRow.total_submissions) * 100)
      : 0;

    return {
      success: true,
      data: {
        summary: {
          totalCourses: summaryRow.total_courses || 0,
          publishedCourses: summaryRow.published_courses || 0,
          activeEnrollments: summaryRow.active_enrollments || 0,
          completedEnrollments: summaryRow.completed_enrollments || 0,
          droppedEnrollments: summaryRow.dropped_enrollments || 0,
          suspendedEnrollments: summaryRow.suspended_enrollments || 0,
          avgProgress: summaryRow.avg_progress || 0,
          quizPassRate,
          quizSubmissions: quizRow.total_submissions || 0,
          pendingGrading: assignmentStats.rows[0]?.pending_grading || 0,
          upcomingLiveClasses: liveStats.rows[0]?.upcoming_live_classes || 0
        },
        enrollmentTrend: trend.rows.map((r) => ({
          label: r.label,
          date: r.date,
          count: r.count || 0
        })),
        courseBreakdown: breakdown.rows.map((r) => ({
          id: r.id,
          title: r.title,
          code: r.code,
          status: r.status,
          visibility: r.visibility,
          activeCount: r.active_count,
          completedCount: r.completed_count,
          avgProgress: r.avg_progress,
          pendingGrading: r.pending_grading
        }))
      }
    };
  });

  fastify.get('/live-classes', { preHandler: authorize('lesson.publish') }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const db = container.resolve('DatabaseClient');
    const { rows } = await db.query(
      `SELECT lc.id, lc.title, lc.meet_url, lc.starts_at, lc.ends_at,
              b.id AS batch_id, b.name AS batch_name,
              c.id AS course_id, c.title AS course_title, c.code AS course_code
       FROM live_classes lc
       JOIN batches b ON b.id = lc.batch_id AND b.deleted_at IS NULL AND b.status = 'ACTIVE'
       JOIN courses c ON c.id = b.course_id AND c.deleted_at IS NULL
       WHERE c.tenant_id = $1 AND lc.cancelled_at IS NULL AND lc.ends_at > NOW()
       ORDER BY lc.starts_at ASC`,
      [request.tenantId]
    );
    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        title: r.title,
        meetUrl: r.meet_url,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        batchId: r.batch_id,
        batchName: r.batch_name,
        courseId: r.course_id,
        courseTitle: r.course_title,
        courseCode: r.course_code
      }))
    };
  });
}

module.exports = academicsRoutes;
