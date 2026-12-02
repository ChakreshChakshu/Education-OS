const { createHash, randomUUID } = require('node:crypto');
const { authorize } = require('../../../middleware/authorize');
const { getUserId, requireTenant, isUuid } = require('../../../middleware/tenantScope');
const { requireActiveEnrollment } = require('../courseEnrollment');

const MiB = 1024 * 1024;
const MAX_PDF_MIB = 50;
const selectSubmissions = `
  SELECT s.*, u.name AS student_name, u.email AS student_email
  FROM assignment_submissions s
  JOIN users u ON u.id = s.student_user_id
  JOIN lesson_modules m ON m.id = s.lesson_module_id
  WHERE m.course_id = $1 AND m.deleted_at IS NULL AND m.content_type = 'ASSIGNMENT'
`;

function serialize(row, tenantId) {
  if (!row) return null;
  const grade = row.grade || {};
  return {
    id: row.id,
    moduleId: row.lesson_module_id,
    studentName: row.student_name,
    studentEmail: row.student_email,
    status: row.status,
    version: row.version,
    fileName: row.file_name,
    fileSize: row.file_size,
    fileHash: row.file_hash,
    fileUrl: `/api/v1/internal/learning/assignments/submissions/${row.id}/file?tenantId=${tenantId}`,
    rubricCriteria: row.rubric,
    passingScore: row.passing_score,
    submittedAt: row.submitted_at,
    gradedAt: row.graded_at,
    ...grade
  };
}

function assignmentPolicy(config = {}) {
  const rubric = config.rubricCriteria;
  const passingScore = Number(config.passingScore ?? 70);
  if (!Array.isArray(rubric) || !rubric.length || rubric.length > 100 ||
      !Number.isFinite(passingScore) || passingScore < 0 || passingScore > 100) return null;
  const criteria = rubric.map((item) => ({
    id: typeof item?.id === 'string' ? item.id : item?.name,
    name: item?.name,
    description: typeof item?.description === 'string' ? item.description : '',
    maxPoints: Number(item?.maxPoints)
  }));
  if (new Set(criteria.map(({ id }) => id)).size !== criteria.length ||
      criteria.some(({ id, name, maxPoints }) => typeof id !== 'string' || !id ||
        typeof name !== 'string' || !name.trim() || !Number.isFinite(maxPoints) || maxPoints <= 0 || maxPoints > 10000)) {
    return null;
  }
  const fileLimit = Math.max(1, Math.min(MAX_PDF_MIB, Number(config.maxFileSizeMB) || 25)) * MiB;
  return { criteria, passingScore, fileLimit, dueDate: Date.parse(config.dueDate), allowLate: config.allowLateSubmissions !== false };
}

function gradeAssignment(submission, { rubricScores, feedbackText, suggestedImprovements, status }) {
  const criteria = submission.rubric;
  const bounds = new Map(criteria.map(({ id, maxPoints }) => [id, maxPoints]));
  for (const [id, score] of Object.entries(rubricScores)) {
    if (!bounds.has(id) || score < 0 || score > bounds.get(id)) return null;
  }
  const scores = Object.fromEntries(criteria.map(({ id }) => [id, Object.hasOwn(rubricScores, id) ? rubricScores[id] : 0]));
  const totalScore = Object.values(scores).reduce((sum, score) => sum + score, 0);
  const maxScore = criteria.reduce((sum, criterion) => sum + criterion.maxPoints, 0);
  const percentage = Math.round(totalScore / maxScore * 100);
  return {
    rubricScores: scores, feedbackText, suggestedImprovements, totalScore, maxScore, percentage,
    passed: status === 'GRADED' && totalScore / maxScore * 100 >= submission.passing_score
  };
}

async function assignmentRoutes(fastify, { container }) {
  fastify.addContentTypeParser('application/pdf', { parseAs: 'buffer' }, (request, body, done) => done(null, body));

  const db = () => container.resolve('DatabaseClient');
  const storage = () => container.resolve('PrivateStorageProvider');
  const storageKey = (tenantId, id) => `private/assignments/${tenantId}/${id}.pdf`;
  const fail = (reply, code, error) => reply.code(code).send({ success: false, error });
  const missing = (reply) => fail(reply, 404, 'Assignment resource not found.');
  const courseFor = async (request, courseId) => {
    const course = isUuid(courseId) && await container.resolve('CourseRepository').findById(courseId);
    return course && course.tenantId === request.tenantId ? course : null;
  };
  const canGrade = (request, course) => container.resolve('RoleAssignmentRepository').hasPermission({
    userId: getUserId(request), tenantId: course.tenantId,
    organizationId: course.organizationId, permissionKey: 'lesson.publish'
  });
  const submissionById = async (id, query = db()) => {
    if (!isUuid(id)) return null;
    const { rows } = await query.query(`
      SELECT s.*, m.course_id, u.name AS student_name, u.email AS student_email
      FROM assignment_submissions s
      JOIN lesson_modules m ON m.id = s.lesson_module_id AND m.deleted_at IS NULL AND m.content_type = 'ASSIGNMENT'
      JOIN users u ON u.id = s.student_user_id
      WHERE s.id = $1`, [id]);
    return rows[0];
  };
  async function getStudentAssignment(request, reply) {
    const lessonId = request.params.lessonId;
    const lesson = isUuid(lessonId) && await container.resolve('LessonModuleRepository').findById(lessonId);
    const course = lesson?.contentType === 'ASSIGNMENT' && lesson.status === 'PUBLISHED' && await courseFor(request, lesson.courseId);
    if (!course) {
      missing(reply);
      return null;
    }
    const studentId = getUserId(request);
    const enrollment = await requireActiveEnrollment(request, reply, container, studentId, course.id);
    return enrollment ? { course, studentId, lesson } : null;
  }

  fastify.get('/:lessonId/submission', { preHandler: authorize('assessment.submit') }, async (request, reply) => {
    const assignment = await getStudentAssignment(request, reply);
    if (!assignment) return;
    const { course, studentId, lesson } = assignment;
    const { rows } = await db().query(`${selectSubmissions}
      AND s.lesson_module_id = $2 AND s.student_user_id = $3
      ORDER BY s.version DESC LIMIT 1`, [course.id, lesson.id, studentId]);
    return { success: true, data: serialize(rows[0], course.tenantId) };
  });

  fastify.post('/:lessonId/submission', {
    preHandler: authorize('assessment.submit'),
    bodyLimit: MAX_PDF_MIB * MiB,
    config: { rateLimit: { max: 15, timeWindow: '1 minute' } },
    schema: { querystring: {
      type: 'object', required: ['filename'], properties: { filename: { type: 'string', minLength: 5, maxLength: 255 } }
    } }
  }, async (request, reply) => {
    const assignment = await getStudentAssignment(request, reply);
    if (!assignment) return;
    const { course, studentId, lesson } = assignment;
    const policy = assignmentPolicy(lesson.quiz || {});
    if (!policy) return fail(reply, 409, 'Ask your instructor to configure a grading rubric for this assignment.');

    const body = request.body;
    const filename = request.query.filename.trim();
    if (!Buffer.isBuffer(body) || !/\.pdf$/i.test(filename) || /[\u0000-\u001f\u007f/\\]/.test(filename) ||
        !body.subarray(0, 8).toString('ascii').match(/^%PDF-\d\.\d$/)) {
      return fail(reply, 400, 'Upload a valid PDF document.');
    }
    if (body.length > policy.fileLimit) return fail(reply, 413, `This assignment accepts PDFs up to ${policy.fileLimit / MiB} MiB.`);

    const id = randomUUID();
    const key = storageKey(course.tenantId, id);
    const fileHash = createHash('sha256').update(body).digest('hex');
    const provider = storage();
    let uploaded = false;
    try {
      const result = await db().transaction(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [studentId, lesson.id]);
        const { rows: [previous] } = await client.query(
          'SELECT version, status FROM assignment_submissions WHERE student_user_id = $1 AND lesson_module_id = $2 ORDER BY version DESC LIMIT 1',
          [studentId, lesson.id]
        );
        if (previous?.status === 'GRADED') return { error: 'This submission has already been graded.' };
        if (!policy.allowLate && Number.isFinite(policy.dueDate) && Date.now() > policy.dueDate && previous?.status !== 'REVISION_REQUESTED') {
          return { error: 'The deadline for this assignment has passed.' };
        }

        await provider.upload(key, body, 'application/pdf');
        uploaded = true;
        await client.query(`
          INSERT INTO assignment_submissions
            (id, student_user_id, lesson_module_id, version, file_name, file_size, file_hash, rubric, passing_score)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
        [id, studentId, lesson.id, (previous?.version ?? 0) + 1, filename, body.length, fileHash,
          JSON.stringify(policy.criteria), policy.passingScore]);
        return { submission: await submissionById(id, client) };
      });
      if (result.error) return fail(reply, 409, result.error);
      return reply.code(201).send({ success: true, data: serialize(result.submission, course.tenantId) });
    } catch (error) {
      request.log.error({ err: error }, 'Assignment upload failed');
      if (uploaded) {
        // A lost connection during COMMIT can leave the result uncertain.
        try {
          if (!(await submissionById(id))) await provider.delete(key);
        } catch (cleanupError) {
          request.log.error({ err: cleanupError, submissionId: id }, 'Could not reconcile assignment file');
        }
      }
      return fail(reply, 503, 'Could not save the assignment PDF. Please try again.');
    }
  });

  fastify.get('/courses/:courseId/submissions', {
    schema: { querystring: { type: 'object', properties: { moduleId: { type: 'string', format: 'uuid' } } } }
  }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const course = await courseFor(request, request.params.courseId);
    if (!course || !(await canGrade(request, course))) return missing(reply);
    const { rows } = await db().query(`${selectSubmissions}
      AND ($2::uuid IS NULL OR s.lesson_module_id = $2)
      AND NOT EXISTS (
        SELECT 1 FROM assignment_submissions newer
        WHERE newer.student_user_id = s.student_user_id AND newer.lesson_module_id = s.lesson_module_id
          AND newer.version > s.version
      )
      ORDER BY s.submitted_at DESC, s.id`, [course.id, request.query.moduleId || null]);
    return { success: true, data: rows.map((row) => serialize(row, course.tenantId)) };
  });

  fastify.get('/submissions/:id/file', async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const row = await submissionById(request.params.id);
    const course = row && await courseFor(request, row.course_id);
    if (!course) return missing(reply);
    if (row.student_user_id === getUserId(request)) {
      if (!(await requireActiveEnrollment(request, reply, container, row.student_user_id, course.id))) return;
    } else if (!(await canGrade(request, course))) return missing(reply);
    const pdf = await storage().download(storageKey(course.tenantId, row.id));
    if (!pdf?.length) return missing(reply);

    return reply.header('Cache-Control', 'private, no-store')
      .header('Content-Security-Policy', "default-src 'none'; sandbox")
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', 'inline; filename="assignment.pdf"')
      .type('application/pdf').send(pdf);
  });

  fastify.patch('/submissions/:id/grade', {
    schema: { body: {
      type: 'object', required: ['rubricScores', 'status'], properties: {
        rubricScores: { type: 'object', maxProperties: 100, additionalProperties: { type: 'number' } },
        feedbackText: { type: 'string', maxLength: 10000, default: '' },
        suggestedImprovements: { type: 'string', maxLength: 10000, default: '' },
        status: { type: 'string', enum: ['GRADED', 'REVISION_REQUESTED'] }
      }
    } }
  }, async (request, reply) => {
    if (!requireTenant(request, reply)) return;
    const row = await submissionById(request.params.id);
    const course = row && await courseFor(request, row.course_id);
    if (!course || row.student_user_id === getUserId(request) || !(await canGrade(request, course))) return missing(reply);
    const grade = gradeAssignment(row, request.body);
    if (!grade) return fail(reply, 400, 'Rubric scores must fall within the assignment’s criteria.');

    const updated = await db().transaction(async (client) => {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [row.student_user_id, row.lesson_module_id]);
      const { rows } = await client.query(`
        UPDATE assignment_submissions s
        SET grade = $2::jsonb, status = $3, graded_at = NOW(), grader_user_id = $4
        WHERE s.id = $1 AND s.status <> 'GRADED' AND NOT EXISTS (
          SELECT 1 FROM assignment_submissions newer WHERE newer.student_user_id = s.student_user_id
            AND newer.lesson_module_id = s.lesson_module_id AND newer.version > s.version
        )
        RETURNING *`, [row.id, JSON.stringify(grade), request.body.status, getUserId(request)]);
      if (rows[0] && grade.passed) {
        const enrollment = await container.resolve('EnrollmentRepository').findByStudentAndCourse(row.student_user_id, course.id);
        if (enrollment?.status === 'ACTIVE' && enrollment.tenantId === course.tenantId) {
          const completed = await container.resolve('MarkLessonCompleteUseCase').saveCompletion({
            studentUserId: row.student_user_id, lessonModuleId: row.lesson_module_id, batchId: enrollment.batchId
          });
          if (completed.isFailure) throw new Error(completed.error);
        }
      }
      return rows[0] && { ...row, ...rows[0] };
    });
    if (!updated) return fail(reply, 409, 'This submission has already been graded or replaced.');
    return { success: true, data: serialize(updated, course.tenantId) };
  });
}

module.exports = assignmentRoutes;
