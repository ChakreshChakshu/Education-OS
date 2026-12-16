<<<<<<< HEAD
const { randomUUID } = require('crypto');
const { authorize } = require('../../../middleware/authorize');
const {
  isDevAuthBypassEnabled,
  requireTenant,
  checkPermission,
  getUserId
} = require('../../../middleware/tenantScope');
const { learningDomain } = require('../../../bootstrap/domain-bridge');
const { QuizSubmission, Score } = learningDomain.domain;
const { ScoringService } = learningDomain.application;
=======
const { isDevAuthBypassEnabled, isUuid } = require('../../../middleware/tenantScope');
const { authorize } = require('../../../middleware/authorize');
const assignmentRoutes = require('./assignments');
const { requireActiveEnrollment } = require('../courseEnrollment');
>>>>>>> 935ba70484ba4c100d8a5ae53df61929c87ae774

const DEV_BYPASS_STUDENT_ID = '018f92ab-1234-7890-a1b2-c3d4e5f6a7b8';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (val) => typeof val === 'string' && UUID_RE.test(val);

// Production uses the token identity only; dev bypass still honours client hints.
function resolveStudentUserId(request, ...devHints) {
  const tokenUserId =
    request.user?.userId || request.user?.id || request.user?.sub || null;

  if (!isDevAuthBypassEnabled()) {
    return tokenUserId;
  }

  for (const hint of devHints) {
    if (typeof hint === 'string' && hint.trim()) {
      return hint;
    }
  }

  return tokenUserId || request.headers['x-user-id'] || DEV_BYPASS_STUDENT_ID;
}

async function getCourseEnrollment(request, reply, container, studentUserId, courseId) {
  if (isDevAuthBypassEnabled()) {
    return requireActiveEnrollment(request, reply, container, studentUserId, courseId);
  }
  const course = isUuid(courseId) && await container.resolve('CourseRepository').findById(courseId);
  if (!request.tenantId || !course || course.tenantId !== request.tenantId) {
    reply.status(404).send({ success: false, error: 'Resource not found' });
    return null;
  }
  return requireActiveEnrollment(request, reply, container, studentUserId, courseId);
}

async function getLessonEnrollment(request, reply, container, studentUserId, lessonModuleId) {
  if (isDevAuthBypassEnabled()) {
    return requireActiveEnrollment(request, reply, container, studentUserId);
  }
  const lesson = isUuid(lessonModuleId) && await container.resolve('LessonModuleRepository').findById(lessonModuleId);
  if (!lesson) {
    reply.status(404).send({ success: false, error: 'Resource not found' });
    return null;
  }
  return getCourseEnrollment(request, reply, container, studentUserId, lesson.courseId);
}

async function ensureQuizGradeItem(container, course, lessonModule) {
  const gradeItemRepo = container.resolve('GradeItemRepository');
  let gradeItem = await gradeItemRepo.findBySource('lesson_module', lessonModule.id);
  if (!gradeItem && lessonModule.contentType === 'QUIZ') {
    const cfg = ScoringService.extractGradeItemConfigFromQuiz(
      lessonModule.title,
      lessonModule.quiz || {}
    );
    gradeItem = await gradeItemRepo.upsertFromSource({
      tenantId: course.tenantId,
      organizationId: course.organizationId || null,
      courseId: course.id,
      itemType: 'quiz',
      sourceRefType: 'lesson_module',
      sourceRefId: lessonModule.id,
      ...cfg
    });
  }
  return gradeItem;
}

async function applyCompletionRuleIfMet(container, { gradeItem, studentUserId, batchId, passed }) {
  if (!gradeItem || gradeItem.sourceRefType !== 'lesson_module') return;
  const shouldComplete =
    gradeItem.completionRule === 'submit' ||
    (gradeItem.completionRule === 'pass' && passed === true);
  if (!shouldComplete) return;
  try {
    const markCompleteUseCase = container.resolve('MarkLessonCompleteUseCase');
    await markCompleteUseCase.execute({
      studentUserId,
      lessonModuleId: gradeItem.sourceRefId,
      batchId: batchId || null
    });
  } catch (e) {
    // Non-fatal: score persistence must remain independent from progress side effects
  }
}

async function learningRoutes(fastify, options) {
  const container = options.container;
  await fastify.register(assignmentRoutes, { prefix: '/assignments', container });

  fastify.post(
    '/lessons/complete',
    {
      preHandler: authorize('lesson.read'),
      schema: { body: { type: 'object', required: ['lessonModuleId'], properties: {
        lessonModuleId: { type: 'string', format: 'uuid' }
      } } }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request, request.body?.studentUserId);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const lessonModuleId = request.body?.lessonModuleId;
      if (!lessonModuleId) {
        return reply.status(400).send({ success: false, error: 'lessonModuleId is required' });
      }

      const enrollment = await getLessonEnrollment(request, reply, container, studentUserId, lessonModuleId);
      if (!enrollment) return;

      const useCase = container.resolve('MarkLessonCompleteUseCase');
      const result = await useCase.execute({
        studentUserId,
        batchId: enrollment.batchId,
        lessonModuleId
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(200).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  fastify.post('/quizzes/start', {
    preHandler: authorize('assessment.submit'),
    schema: {
      body: {
        type: 'object',
        required: ['lessonModuleId'],
        properties: { lessonModuleId: { type: 'string', format: 'uuid' } }
      }
    }
  }, async (request, reply) => {
    const studentUserId = resolveStudentUserId(request);
    if (!studentUserId) return reply.code(401).send({ success: false, error: 'Unauthorized' });
    const { lessonModuleId } = request.body;
    if (!(await getLessonEnrollment(request, reply, container, studentUserId, lessonModuleId))) return;

    const result = await container.resolve('SubmitQuizUseCase').start({ studentUserId, lessonModuleId });
    if (result.isFailure) return reply.code(400).send({ success: false, error: result.error });
    return reply.send({ success: true, data: result.getValue() });
  });

  fastify.post(
    '/quizzes/submit',
    {
      preHandler: authorize('assessment.submit'),
      schema: {
        body: {
          type: 'object',
          required: ['lessonModuleId', 'attemptId', 'answers'],
          additionalProperties: false,
          properties: {
            lessonModuleId: { type: 'string', format: 'uuid' },
            attemptId: { type: 'string', format: 'uuid' },
            answers: {
              type: 'object',
              additionalProperties: {
                type: 'array',
                items: { type: 'string', minLength: 1 },
                uniqueItems: true
              }
            }
          }
        }
      }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const { lessonModuleId, attemptId, answers } = request.body;
      const enrollment = await getLessonEnrollment(request, reply, container, studentUserId, lessonModuleId);
      if (!enrollment) return;

      const result = await container.resolve('SubmitQuizUseCase').execute({
        studentUserId,
        lessonModuleId,
        attemptId,
        answers,
        batchId: enrollment.batchId
      });
      if (result.isFailure) {
        return reply.status(400).send({ success: false, error: result.error });
      }

      return reply.status(201).send({ success: true, data: result.getValue() });
    }
  );

  fastify.get(
    '/courses/:courseId/progress',
    { preHandler: authorize('lesson.read') },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request, request.query?.studentUserId);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      if (!(await getCourseEnrollment(request, reply, container, studentUserId, request.params.courseId))) {
        return;
      }

      const progressRepo = container.resolve('StudentProgressRepository');
      const moduleRepo = container.resolve('LessonModuleRepository');

      const [courseModules, studentProgress] = await Promise.all([
        moduleRepo.findByCourseId(request.params.courseId),
        progressRepo.findByStudent(studentUserId)
      ]);

      const courseModuleIds = new Set(courseModules.map((m) => m.id));
      const completedModules = studentProgress.filter((p) => courseModuleIds.has(p.lessonModuleId) && p.status === 'COMPLETED');
      const completedLessonIds = [...new Set(completedModules.map((p) => p.lessonModuleId))];
      const totalModules = courseModules.length;
      const progressPercent = totalModules > 0 ? Math.round((completedLessonIds.length / totalModules) * 100) : 0;

      return reply.send({
        success: true,
        data: {
          studentUserId,
          courseId: request.params.courseId,
          completedLessonIds,
          totalModules,
          completedCount: completedLessonIds.length,
          progressPercent
        }
      });
    }
  );

  fastify.get(
    '/lessons/:lessonId/notes',
    {
      preHandler: authorize('lesson.read'),
      schema: {
        params: {
          type: 'object',
          required: ['lessonId'],
          properties: {
            lessonId: { type: 'string', format: 'uuid' }
          }
        }
      }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      if (!(await getLessonEnrollment(request, reply, container, studentUserId, request.params.lessonId))) {
        return;
      }

      const useCase = container.resolve('GetLessonNoteUseCase');
      const result = await useCase.execute({
        studentUserId,
        lessonModuleId: request.params.lessonId
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(200).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  fastify.put(
    '/lessons/:lessonId/notes',
    {
      preHandler: authorize('lesson.read'),
      schema: {
        params: {
          type: 'object',
          required: ['lessonId'],
          properties: {
            lessonId: { type: 'string', format: 'uuid' }
          }
        },
        body: {
          type: 'object',
          required: ['content'],
          properties: {
            content: { type: 'string' },
            studentUserId: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      if (!(await getLessonEnrollment(request, reply, container, studentUserId, request.params.lessonId))) {
        return;
      }

      const useCase = container.resolve('SaveLessonNoteUseCase');
      const result = await useCase.execute({
        studentUserId,
        lessonModuleId: request.params.lessonId,
        content: request.body.content
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(200).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  fastify.get(
    '/lessons/:lessonId/bookmarks',
    {
      preHandler: authorize('lesson.read'),
      schema: {
        params: {
          type: 'object',
          required: ['lessonId'],
          properties: {
            lessonId: { type: 'string', format: 'uuid' }
          }
        }
      }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      if (!(await getLessonEnrollment(request, reply, container, studentUserId, request.params.lessonId))) {
        return;
      }

      const useCase = container.resolve('GetLessonBookmarksUseCase');
      const result = await useCase.execute({
        studentUserId,
        lessonModuleId: request.params.lessonId
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(200).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  fastify.post(
    '/lessons/:lessonId/bookmarks',
    {
      preHandler: authorize('lesson.read'),
      schema: {
        params: {
          type: 'object',
          required: ['lessonId'],
          properties: {
            lessonId: { type: 'string', format: 'uuid' }
          }
        },
        body: {
          type: 'object',
          required: ['timestampSeconds'],
          properties: {
            timestampSeconds: { type: 'number', minimum: 0 },
            title: { type: 'string' },
            note: { type: 'string' }
          }
        }
      }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      if (!(await getLessonEnrollment(request, reply, container, studentUserId, request.params.lessonId))) {
        return;
      }

      const useCase = container.resolve('CreateLessonBookmarkUseCase');
      const result = await useCase.execute({
        studentUserId,
        lessonModuleId: request.params.lessonId,
        timestampSeconds: request.body.timestampSeconds,
        title: request.body.title,
        note: request.body.note
      });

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

  fastify.delete(
    '/lessons/:lessonId/bookmarks/:bookmarkId',
    {
      preHandler: authorize('lesson.read'),
      schema: {
        params: {
          type: 'object',
          required: ['lessonId', 'bookmarkId'],
          properties: {
            lessonId: { type: 'string', format: 'uuid' },
            bookmarkId: { type: 'string', format: 'uuid' }
          }
        }
      }
    },
    async (request, reply) => {
      const studentUserId = resolveStudentUserId(request);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      if (!(await getLessonEnrollment(request, reply, container, studentUserId, request.params.lessonId))) {
        return;
      }

      const useCase = container.resolve('DeleteLessonBookmarkUseCase');
      const result = await useCase.execute({
        bookmarkId: request.params.bookmarkId,
        lessonModuleId: request.params.lessonId,
        studentUserId
      });

      if (result.isFailure) {
        return reply.status(400).send({
          success: false,
          error: result.error
        });
      }

      return reply.status(200).send({
        success: true,
        data: result.getValue()
      });
    }
  );

  // =========================================================================
  // QUIZ ASSESSMENT & SCORING ENDPOINTS (grade_item + score_result)
  // =========================================================================

  fastify.get(
    '/quizzes/:moduleId',
    { preHandler: authorize('lesson.read') },
    async (request, reply) => {
      const { moduleId } = request.params;
      if (!isUuid(moduleId)) {
        return reply.status(404).send({ success: false, error: 'Quiz module not found' });
      }

      const studentUserId = resolveStudentUserId(request, request.query?.studentUserId);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const moduleRepo = container.resolve('LessonModuleRepository');
      const courseRepo = container.resolve('CourseRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');

      const lessonModule = await moduleRepo.findById(moduleId);
      if (!lessonModule || lessonModule.contentType !== 'QUIZ') {
        return reply.status(404).send({ success: false, error: 'Quiz module not found' });
      }

      const course = await courseRepo.findById(lessonModule.courseId);
      if (!course || (!isDevAuthBypassEnabled() && request.tenantId && course.tenantId !== request.tenantId)) {
        return reply.status(404).send({ success: false, error: 'Resource not found' });
      }

      const gradeItem = await ensureQuizGradeItem(container, course, lessonModule);
      const strippedQuiz = ScoringService.stripQuizForStudent(lessonModule.quiz || { title: lessonModule.title });
      const attempts = gradeItem
        ? await scoreResultRepo.findByGradeItemAndStudent(gradeItem.id, studentUserId)
        : [];

      const effectiveScore = gradeItem ? ScoringService.resolveEffectiveScore(attempts, gradeItem) : null;
      const originalAttemptCount = attempts.filter((a) => !a.supersedesId && a.status !== 'excluded').length;
      const maxAttempts = strippedQuiz?.maxAttempts !== undefined ? Number(strippedQuiz.maxAttempts) : 3;
      const canRetake = maxAttempts === 0 || originalAttemptCount < maxAttempts;

      return reply.send({
        success: true,
        data: {
          gradeItem,
          quiz: strippedQuiz,
          attempts,
          effectiveScore,
          originalAttemptCount,
          maxAttempts,
          canRetake
        }
      });
    }
  );

  fastify.post(
    '/quizzes/:moduleId/attempts',
    { preHandler: authorize('assessment.submit') },
    async (request, reply) => {
      const { moduleId } = request.params;
      if (!isUuid(moduleId)) {
        return reply.status(404).send({ success: false, error: 'Quiz module not found' });
      }

      const studentUserId = resolveStudentUserId(request, request.body?.studentUserId);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const moduleRepo = container.resolve('LessonModuleRepository');
      const courseRepo = container.resolve('CourseRepository');
      const quizSubRepo = container.resolve('QuizSubmissionRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');

      const lessonModule = await moduleRepo.findById(moduleId);
      if (!lessonModule || lessonModule.contentType !== 'QUIZ') {
        return reply.status(404).send({ success: false, error: 'Quiz module not found' });
      }

      const course = await courseRepo.findById(lessonModule.courseId);
      if (!course || (!isDevAuthBypassEnabled() && request.tenantId && course.tenantId !== request.tenantId)) {
        return reply.status(404).send({ success: false, error: 'Resource not found' });
      }

      const gradeItem = await ensureQuizGradeItem(container, course, lessonModule);
      if (!gradeItem || !gradeItem.isActive) {
        return reply.status(400).send({ success: false, error: 'This assessment is currently inactive.' });
      }

      const existingAttempts = await scoreResultRepo.findByGradeItemAndStudent(gradeItem.id, studentUserId);
      const originalAttemptCount = existingAttempts.filter(
        (a) => !a.supersedesId && a.status !== 'excluded'
      ).length;
      const maxAttempts =
        lessonModule.quiz?.maxAttempts !== undefined ? Number(lessonModule.quiz.maxAttempts) : 3;

      if (maxAttempts > 0 && originalAttemptCount >= maxAttempts) {
        return reply.status(400).send({
          success: false,
          error: `Maximum attempts (${maxAttempts}) reached for this quiz.`
        });
      }

      const answers = request.body?.answers || {};
      const evaluation = ScoringService.evaluateQuizAnswers({
        quizConfig: lessonModule.quiz || {},
        answers,
        gradeItem
      });

      const submissionId = randomUUID();
      const scoreVoRes = Score.create(Math.min(100, Math.max(0, evaluation.percentage)));
      if (scoreVoRes.isSuccess) {
        const subRes = QuizSubmission.create(
          {
            studentUserId,
            lessonModuleId: moduleId,
            score: scoreVoRes.getValue(),
            passed: evaluation.passed
          },
          submissionId
        );
        if (subRes.isSuccess) {
          const subEntity = subRes.getValue();
          subEntity.props.passed = evaluation.passed;
          await quizSubRepo.save(subEntity);
        }
      }

      const now = new Date();
      const scoreResult = await scoreResultRepo.createAttemptResult({
        tenantId: course.tenantId,
        organizationId: course.organizationId || null,
        courseId: course.id,
        gradeItemId: gradeItem.id,
        studentUserId,
        marksEarned: evaluation.marksEarned,
        percentage: evaluation.percentage,
        passed: evaluation.passed,
        maxMarks: evaluation.maxMarks,
        passingType: evaluation.passingType,
        passingValue: evaluation.passingValue,
        status: 'graded',
        sourceType: 'auto',
        contentVersion: evaluation.contentVersion,
        submissionRefId: submissionId,
        submittedAt: now,
        gradedAt: now
      });

      await applyCompletionRuleIfMet(container, {
        gradeItem,
        studentUserId,
        batchId: request.body?.batchId,
        passed: evaluation.passed
      });

      const updatedAttempts = await scoreResultRepo.findByGradeItemAndStudent(gradeItem.id, studentUserId);
      const effectiveScore = ScoringService.resolveEffectiveScore(updatedAttempts, gradeItem);
      const newOriginalCount = updatedAttempts.filter((a) => !a.supersedesId && a.status !== 'excluded').length;

      return reply.status(201).send({
        success: true,
        data: {
          scoreResult,
          effectiveScore,
          attempts: updatedAttempts,
          originalAttemptCount: newOriginalCount,
          maxAttempts,
          canRetake: maxAttempts === 0 || newOriginalCount < maxAttempts,
          questionSnapshots: evaluation.questionSnapshots
        }
      });
    }
  );

  fastify.get(
    '/courses/:courseId/gradebook',
    { preHandler: authorize('lesson.publish') },
    async (request, reply) => {
      const { courseId } = request.params;
      if (!isUuid(courseId)) {
        return reply.status(404).send({ success: false, error: 'Course not found' });
      }

      const courseRepo = container.resolve('CourseRepository');
      const moduleRepo = container.resolve('LessonModuleRepository');
      const gradeItemRepo = container.resolve('GradeItemRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');
      const enrollmentRepo = container.resolve('EnrollmentRepository');

      const course = await courseRepo.findById(courseId);
      if (!course || (!isDevAuthBypassEnabled() && request.tenantId && course.tenantId !== request.tenantId)) {
        return reply.status(404).send({ success: false, error: 'Course not found' });
      }

      const modules = await moduleRepo.findByCourseId(courseId);
      for (const m of modules) {
        if (m.contentType === 'QUIZ') {
          await ensureQuizGradeItem(container, course, m);
        }
      }

      const [gradeItems, enrollments, scoreResults] = await Promise.all([
        gradeItemRepo.findByCourseId(courseId, { includeInactive: true }),
        enrollmentRepo.findByTenant({ tenantId: course.tenantId, courseId }),
        scoreResultRepo.findByCourseId(courseId)
      ]);

      // Group score results by studentUserId -> gradeItemId
      const attemptsByCell = new Map();
      const studentMetaById = new Map();

      for (const enr of enrollments) {
        studentMetaById.set(enr.studentUserId, {
          studentUserId: enr.studentUserId,
          studentName: enr.studentName || 'Student',
          studentEmail: enr.studentEmail || '',
          batchName: enr.batchName || 'General Cohort',
          enrollmentStatus: enr.status
        });
      }

      for (const sr of scoreResults) {
        if (!studentMetaById.has(sr.studentUserId)) {
          studentMetaById.set(sr.studentUserId, {
            studentUserId: sr.studentUserId,
            studentName: sr.studentName || 'Student',
            studentEmail: sr.studentEmail || '',
            batchName: 'External / Historical',
            enrollmentStatus: 'ACTIVE'
          });
        }
        const key = `${sr.studentUserId}:${sr.gradeItemId}`;
        if (!attemptsByCell.has(key)) attemptsByCell.set(key, []);
        attemptsByCell.get(key).push(sr);
      }

      const activeItems = gradeItems.filter((gi) => gi.isActive);

      const students = Array.from(studentMetaById.values()).map((stu) => {
        const items = {};
        let pctSum = 0;
        let gradedCount = 0;
        let passedCount = 0;

        for (const gi of gradeItems) {
          const cellAttempts = attemptsByCell.get(`${stu.studentUserId}:${gi.id}`) || [];
          const effectiveScore = ScoringService.resolveEffectiveScore(cellAttempts, gi);
          items[gi.id] = {
            effectiveScore,
            attempts: cellAttempts
          };
          if (gi.isActive && effectiveScore && effectiveScore.status === 'graded' && effectiveScore.percentage !== null) {
            pctSum += Number(effectiveScore.percentage);
            gradedCount += 1;
            if (effectiveScore.passed) passedCount += 1;
          }
        }

        return {
          ...stu,
          items,
          summary: {
            gradedCount,
            passedCount,
            totalActiveItems: activeItems.length,
            averagePercentage: gradedCount > 0 ? ScoringService.round2(pctSum / gradedCount) : null
          }
        };
      });

      const itemSummaries = {};
      for (const gi of gradeItems) {
        let sumPct = 0;
        let graded = 0;
        let passed = 0;
        for (const stu of students) {
          const eff = stu.items[gi.id]?.effectiveScore;
          if (eff && eff.status === 'graded' && eff.percentage !== null) {
            sumPct += Number(eff.percentage);
            graded += 1;
            if (eff.passed) passed += 1;
          }
        }
        itemSummaries[gi.id] = {
          gradedCount: graded,
          passedCount: passed,
          averagePercentage: graded > 0 ? ScoringService.round2(sumPct / graded) : null,
          passRate: graded > 0 ? ScoringService.round2((passed / graded) * 100) : null
        };
      }

      return reply.send({
        success: true,
        data: {
          courseId,
          gradeItems,
          students,
          itemSummaries
        }
      });
    }
  );

  fastify.post(
    '/score-results/:id/override',
    { preHandler: authorize('lesson.publish') },
    async (request, reply) => {
      const { id } = request.params;
      if (!isUuid(id)) {
        return reply.status(404).send({ success: false, error: 'Score result not found' });
      }

      const { marksEarned, feedback } = request.body || {};
      if (marksEarned === undefined || marksEarned === null || Number.isNaN(Number(marksEarned))) {
        return reply.status(400).send({ success: false, error: 'Valid marksEarned is required' });
      }

      const scoreResultRepo = container.resolve('ScoreResultRepository');
      const gradeItemRepo = container.resolve('GradeItemRepository');

      const target = await scoreResultRepo.findById(id);
      if (!target) {
        return reply.status(404).send({ success: false, error: 'Score result not found' });
      }

      if (!(await assertCourseInTenant(request, reply, container, target.courseId))) {
        return;
      }

      const numericMarks = Number(marksEarned);
      if (numericMarks < 0 || numericMarks > target.maxMarks) {
        return reply.status(400).send({
          success: false,
          error: `marksEarned must be between 0 and ${target.maxMarks}`
        });
      }

      const metrics = ScoringService.computeGradeMetrics({
        marksEarned: numericMarks,
        maxMarks: target.maxMarks,
        passingType: target.passingType,
        passingValue: target.passingValue
      });

      const gradedByUserId = getUserId(request) || null;
      const overrideRow = await scoreResultRepo.createOverride({
        targetScoreResultId: target.id,
        marksEarned: metrics.marksEarned,
        percentage: metrics.percentage,
        passed: metrics.passed,
        gradedByUserId,
        feedback: feedback || null
      });

      const gradeItem = await gradeItemRepo.findById(target.gradeItemId);
      await applyCompletionRuleIfMet(container, {
        gradeItem,
        studentUserId: target.studentUserId,
        passed: metrics.passed
      });

      return reply.status(201).send({
        success: true,
        data: overrideRow
      });
    }
  );

  fastify.post(
    '/grade-items/:gradeItemId/manual-score',
    { preHandler: authorize('lesson.publish') },
    async (request, reply) => {
      const { gradeItemId } = request.params;
      if (!isUuid(gradeItemId)) {
        return reply.status(404).send({ success: false, error: 'Grade item not found' });
      }

      const { studentUserId, marksEarned, feedback } = request.body || {};
      if (!isUuid(studentUserId)) {
        return reply.status(400).send({ success: false, error: 'Valid studentUserId is required' });
      }
      if (marksEarned === undefined || marksEarned === null || Number.isNaN(Number(marksEarned))) {
        return reply.status(400).send({ success: false, error: 'Valid marksEarned is required' });
      }

      const gradeItemRepo = container.resolve('GradeItemRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');

      const gradeItem = await gradeItemRepo.findById(gradeItemId);
      if (!gradeItem) {
        return reply.status(404).send({ success: false, error: 'Grade item not found' });
      }
      if (!(await assertCourseInTenant(request, reply, container, gradeItem.courseId))) {
        return;
      }

      const numericMarks = Number(marksEarned);
      if (numericMarks < 0 || numericMarks > gradeItem.maxMarks) {
        return reply.status(400).send({
          success: false,
          error: `marksEarned must be between 0 and ${gradeItem.maxMarks}`
        });
      }

      const metrics = ScoringService.computeGradeMetrics({
        marksEarned: numericMarks,
        maxMarks: gradeItem.maxMarks,
        passingType: gradeItem.passingType,
        passingValue: gradeItem.passingValue
      });

      const now = new Date();
      const created = await scoreResultRepo.createAttemptResult({
        tenantId: gradeItem.tenantId,
        organizationId: gradeItem.organizationId || null,
        courseId: gradeItem.courseId,
        gradeItemId: gradeItem.id,
        studentUserId,
        marksEarned: metrics.marksEarned,
        percentage: metrics.percentage,
        passed: metrics.passed,
        maxMarks: gradeItem.maxMarks,
        passingType: gradeItem.passingType,
        passingValue: gradeItem.passingValue,
        status: 'graded',
        sourceType: 'manual',
        submittedAt: now,
        gradedAt: now,
        gradedByUserId: getUserId(request) || null,
        feedback: feedback || null
      });

      await applyCompletionRuleIfMet(container, {
        gradeItem,
        studentUserId,
        passed: metrics.passed
      });

      return reply.status(201).send({
        success: true,
        data: created
      });
    }
  );

  fastify.patch(
    '/score-results/:id/status',
    { preHandler: authorize('lesson.publish') },
    async (request, reply) => {
      const { id } = request.params;
      if (!isUuid(id)) {
        return reply.status(404).send({ success: false, error: 'Score result not found' });
      }

      const { status, feedback } = request.body || {};
      if (!['excluded', 'graded'].includes(status)) {
        return reply.status(400).send({ success: false, error: 'status must be excluded or graded' });
      }

      const scoreResultRepo = container.resolve('ScoreResultRepository');
      const target = await scoreResultRepo.findById(id);
      if (!target) {
        return reply.status(404).send({ success: false, error: 'Score result not found' });
      }
      if (!(await assertCourseInTenant(request, reply, container, target.courseId))) {
        return;
      }

      if (status === 'graded' && target.marksEarned === null) {
        return reply.status(400).send({ success: false, error: 'Cannot mark ungraded attempt as graded' });
      }

      const updated = await scoreResultRepo.updateStatus(id, {
        status,
        gradedByUserId: getUserId(request) || null,
        feedback
      });

      return reply.send({
        success: true,
        data: updated
      });
    }
  );

  fastify.get(
    '/courses/:courseId/my-scores',
    { preHandler: authorize('course.read') },
    async (request, reply) => {
      const { courseId } = request.params;
      if (!isUuid(courseId)) {
        return reply.send({
          success: true,
          data: { courseId, items: [], summary: { gradedCount: 0, totalItems: 0, passedCount: 0, averagePercentage: null } }
        });
      }

      const courseRepo = container.resolve('CourseRepository');
      const moduleRepo = container.resolve('LessonModuleRepository');
      const gradeItemRepo = container.resolve('GradeItemRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');

      const course = await courseRepo.findById(courseId);
      if (!course || (!isDevAuthBypassEnabled() && request.tenantId && course.tenantId !== request.tenantId)) {
        return reply.status(404).send({ success: false, error: 'Course not found' });
      }

      const canViewOthers = isDevAuthBypassEnabled() || (await checkPermission(request, 'course.update'));
      const requestedStudentId = request.query?.studentUserId;
      const studentUserId =
        canViewOthers && isUuid(requestedStudentId)
          ? requestedStudentId
          : resolveStudentUserId(request);

      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const modules = await moduleRepo.findByCourseId(courseId);
      for (const m of modules) {
        if (m.contentType === 'QUIZ') {
          await ensureQuizGradeItem(container, course, m);
        }
      }

      const [gradeItems, scoreResults] = await Promise.all([
        gradeItemRepo.findByCourseId(courseId, { includeInactive: false }),
        scoreResultRepo.findByStudentAndTenant(studentUserId, course.tenantId, { courseId })
      ]);

      const byItem = new Map();
      for (const sr of scoreResults) {
        if (!byItem.has(sr.gradeItemId)) byItem.set(sr.gradeItemId, []);
        byItem.get(sr.gradeItemId).push(sr);
      }

      let pctSum = 0;
      let gradedCount = 0;
      let passedCount = 0;
      let totalMarksEarned = 0;
      let totalMaxMarks = 0;

      const items = gradeItems.map((gi) => {
        const attempts = byItem.get(gi.id) || [];
        const effectiveScore = ScoringService.resolveEffectiveScore(attempts, gi);
        if (effectiveScore && effectiveScore.status === 'graded' && effectiveScore.percentage !== null) {
          pctSum += Number(effectiveScore.percentage);
          gradedCount += 1;
          if (effectiveScore.passed) passedCount += 1;
          totalMarksEarned += Number(effectiveScore.marksEarned || 0);
          totalMaxMarks += Number(effectiveScore.maxMarks || gi.maxMarks || 0);
        }
        return {
          gradeItem: gi,
          effectiveScore,
          attempts
        };
      });

      return reply.send({
        success: true,
        data: {
          courseId,
          studentUserId,
          items,
          summary: {
            gradedCount,
            passedCount,
            totalItems: gradeItems.length,
            averagePercentage: gradedCount > 0 ? ScoringService.round2(pctSum / gradedCount) : null,
            totalMarksEarned: ScoringService.round2(totalMarksEarned),
            totalMaxMarks: ScoringService.round2(totalMaxMarks)
          }
        }
      });
    }
  );

  fastify.get(
    '/scores/my-summary',
    { preHandler: authorize('course.read') },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }
      const studentUserId = resolveStudentUserId(request, request.query?.studentUserId);
      if (!studentUserId) {
        return reply.status(401).send({ success: false, error: 'Unauthorized' });
      }

      const enrollmentRepo = container.resolve('EnrollmentRepository');
      const courseRepo = container.resolve('CourseRepository');
      const moduleRepo = container.resolve('LessonModuleRepository');
      const gradeItemRepo = container.resolve('GradeItemRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');

      const enrollments = await enrollmentRepo.findByTenant({
        tenantId: request.tenantId,
        studentUserId
      });

      const courseIds = [...new Set(enrollments.map((e) => e.courseId).filter(Boolean))];
      for (const cId of courseIds) {
        const [course, modules] = await Promise.all([
          courseRepo.findById(cId),
          moduleRepo.findByCourseId(cId)
        ]);
        if (course) {
          for (const m of modules) {
            if (m.contentType === 'QUIZ') {
              await ensureQuizGradeItem(container, course, m);
            }
          }
        }
      }

      const [gradeItems, scoreResults] = await Promise.all([
        gradeItemRepo.findByCourseIds(courseIds, { includeInactive: false }),
        scoreResultRepo.findByStudentAndTenant(studentUserId, request.tenantId)
      ]);

      const scoresByItem = new Map();
      for (const sr of scoreResults) {
        if (!scoresByItem.has(sr.gradeItemId)) scoresByItem.set(sr.gradeItemId, []);
        scoresByItem.get(sr.gradeItemId).push(sr);
      }

      const itemsByCourse = new Map();
      for (const gi of gradeItems) {
        if (!itemsByCourse.has(gi.courseId)) itemsByCourse.set(gi.courseId, []);
        itemsByCourse.get(gi.courseId).push(gi);
      }

      let totalGraded = 0;
      let totalPassed = 0;
      let quizzesPassedCount = 0;
      let pctSum = 0;
      let totalMarksEarned = 0;
      let totalMaxMarks = 0;
      const byCourseMap = {};

      const byCourse = enrollments.map((enr) => {
        const cItems = itemsByCourse.get(enr.courseId) || [];
        let cPctSum = 0;
        let cGraded = 0;
        let cPassed = 0;

        for (const gi of cItems) {
          const eff = ScoringService.resolveEffectiveScore(scoresByItem.get(gi.id) || [], gi);
          if (eff && eff.status === 'graded' && eff.percentage !== null) {
            cPctSum += Number(eff.percentage);
            cGraded += 1;
            totalGraded += 1;
            pctSum += Number(eff.percentage);
            totalMarksEarned += Number(eff.marksEarned || 0);
            totalMaxMarks += Number(eff.maxMarks || gi.maxMarks || 0);
            if (eff.passed) {
              cPassed += 1;
              totalPassed += 1;
              if (gi.itemType === 'quiz') quizzesPassedCount += 1;
            }
          }
        }

        const avg = cGraded > 0 ? ScoringService.round2(cPctSum / cGraded) : null;
        const summary = {
          courseId: enr.courseId,
          courseTitle: enr.courseTitle || 'Course',
          courseCode: enr.courseCode || 'CS',
          totalItems: cItems.length,
          gradedCount: cGraded,
          passedCount: cPassed,
          averagePercentage: avg
        };
        byCourseMap[enr.courseId] = summary;
        return summary;
      });

      const gradeItemById = new Map(gradeItems.map((gi) => [gi.id, gi]));
      const recentResults = [...scoreResults]
        .filter((r) => r.isCurrent && r.status === 'graded' && gradeItemById.has(r.gradeItemId))
        .sort((a, b) => new Date(b.gradedAt || b.createdAt) - new Date(a.gradedAt || a.createdAt))
        .slice(0, 8)
        .map((r) => {
          const gi = gradeItemById.get(r.gradeItemId);
          return {
            ...r,
            title: gi?.title || 'Assessment',
            itemType: gi?.itemType || 'quiz',
            courseTitle: byCourseMap[r.courseId]?.courseTitle || 'Course',
            courseCode: byCourseMap[r.courseId]?.courseCode || 'CS'
          };
        });

      return reply.send({
        success: true,
        data: {
          studentUserId,
          gradedCount: totalGraded,
          passedCount: totalPassed,
          quizzesPassedCount,
          totalItems: gradeItems.length,
          overallAveragePercentage: totalGraded > 0 ? ScoringService.round2(pctSum / totalGraded) : null,
          totalMarksEarned: ScoringService.round2(totalMarksEarned),
          totalMaxMarks: ScoringService.round2(totalMaxMarks),
          byCourse,
          byCourseMap,
          recentResults
        }
      });
    }
  );

  fastify.get(
    '/scores/tenant-summary',
    { preHandler: authorize('course.update') },
    async (request, reply) => {
      if (!requireTenant(request, reply)) {
        return;
      }

      const courseRepo = container.resolve('CourseRepository');
      const gradeItemRepo = container.resolve('GradeItemRepository');
      const scoreResultRepo = container.resolve('ScoreResultRepository');

      const courses = await courseRepo.findByTenantId(request.tenantId);
      const courseIds = courses.map((c) => c.id);

      const [gradeItems, scoreResults] = await Promise.all([
        gradeItemRepo.findByCourseIds(courseIds, { includeInactive: false }),
        scoreResultRepo.findByTenantId(request.tenantId)
      ]);

      const activeItemById = new Map(gradeItems.map((gi) => [gi.id, gi]));
      const itemsByCourse = new Map();
      for (const gi of gradeItems) {
        if (!itemsByCourse.has(gi.courseId)) itemsByCourse.set(gi.courseId, []);
        itemsByCourse.get(gi.courseId).push(gi);
      }

      // Group score results by student:course -> gradeItemId
      const grouped = new Map();
      for (const sr of scoreResults) {
        if (!activeItemById.has(sr.gradeItemId)) continue;
        const scKey = `${sr.studentUserId}:${sr.courseId}`;
        if (!grouped.has(scKey)) grouped.set(scKey, new Map());
        const itemMap = grouped.get(scKey);
        if (!itemMap.has(sr.gradeItemId)) itemMap.set(sr.gradeItemId, []);
        itemMap.get(sr.gradeItemId).push(sr);
      }

      const byEnrollmentKey = {};
      let globalPctSum = 0;
      let globalGradedCount = 0;
      let globalPassedCount = 0;

      for (const [scKey, itemMap] of grouped.entries()) {
        const courseId = scKey.split(':')[1];
        const courseItems = itemsByCourse.get(courseId) || [];
        let pctSum = 0;
        let gradedCount = 0;
        let passedCount = 0;

        for (const gi of courseItems) {
          const eff = ScoringService.resolveEffectiveScore(itemMap.get(gi.id) || [], gi);
          if (eff && eff.status === 'graded' && eff.percentage !== null) {
            pctSum += Number(eff.percentage);
            gradedCount += 1;
            globalPctSum += Number(eff.percentage);
            globalGradedCount += 1;
            if (eff.passed) {
              passedCount += 1;
              globalPassedCount += 1;
            }
          }
        }

        byEnrollmentKey[scKey] = {
          gradedCount,
          passedCount,
          totalItems: courseItems.length,
          averagePercentage: gradedCount > 0 ? ScoringService.round2(pctSum / gradedCount) : null
        };
      }

      return reply.send({
        success: true,
        data: {
          byEnrollmentKey,
          stats: {
            totalGradeItems: gradeItems.length,
            totalGradedCells: globalGradedCount,
            passRate: globalGradedCount > 0 ? ScoringService.round2((globalPassedCount / globalGradedCount) * 100) : null,
            averagePercentage: globalGradedCount > 0 ? ScoringService.round2(globalPctSum / globalGradedCount) : null
          }
        }
      });
    }
  );
}

module.exports = learningRoutes;
