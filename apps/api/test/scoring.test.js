const test = require('node:test');
const assert = require('node:assert/strict');
const Fastify = require('fastify');
const crypto = require('crypto');

const { Container } = require('../src/bootstrap/container');
const academicsRoutes = require('../src/routes/v1/internal/academics');
const learningRoutes = require('../src/routes/v1/internal/learning');
const { academicsDomain, learningDomain, infraDatabase } = require('../src/bootstrap/domain-bridge');

const { Course, CourseCode } = academicsDomain.domain;
const { Enrollment } = learningDomain.domain;
const { MarkLessonCompleteUseCase } = learningDomain.application;
const {
  DrizzleCourseRepository,
  DrizzleBatchRepository,
  DrizzleLessonModuleRepository,
  DrizzleStudentProgressRepository,
  DrizzleQuizSubmissionRepository,
  DrizzleEnrollmentRepository,
  DrizzleGradeItemRepository,
  DrizzleScoreResultRepository
} = infraDatabase;

async function buildTestApp() {
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_DEV_AUTH_BYPASS = 'true';
  const app = Fastify();
  const c = new Container();

  const courseRepo = new DrizzleCourseRepository();
  const batchRepo = new DrizzleBatchRepository();
  const moduleRepo = new DrizzleLessonModuleRepository();
  const progressRepo = new DrizzleStudentProgressRepository();
  const quizSubRepo = new DrizzleQuizSubmissionRepository();
  const enrollmentRepo = new DrizzleEnrollmentRepository();
  const gradeItemRepo = new DrizzleGradeItemRepository();
  const scoreResultRepo = new DrizzleScoreResultRepository();

  c.register('CourseRepository', () => courseRepo);
  c.register('BatchRepository', () => batchRepo);
  c.register('LessonModuleRepository', () => moduleRepo);
  c.register('StudentProgressRepository', () => progressRepo);
  c.register('QuizSubmissionRepository', () => quizSubRepo);
  c.register('EnrollmentRepository', () => enrollmentRepo);
  c.register('GradeItemRepository', () => gradeItemRepo);
  c.register('ScoreResultRepository', () => scoreResultRepo);
  c.register(
    'MarkLessonCompleteUseCase',
    () => new MarkLessonCompleteUseCase({ studentProgressRepository: progressRepo, lessonModuleRepository: moduleRepo })
  );

  const tenantId = crypto.randomUUID();
  const courseId = crypto.randomUUID();
  const studentId = crypto.randomUUID();

  const course = Course.create(
    {
      tenantId,
      title: 'Distributed Systems',
      code: CourseCode.create('CS-402').getValue(),
      credits: 4,
      status: 'PUBLISHED'
    },
    courseId
  ).getValue();
  await courseRepo.save(course);

  const enrollment = Enrollment.create({
    tenantId,
    studentUserId: studentId,
    courseId,
    status: 'ACTIVE'
  }).getValue();
  enrollment.studentName = 'Ada Lovelace';
  enrollment.studentEmail = 'ada@eos.edu';
  await enrollmentRepo.save(enrollment);

  app.addHook('onRequest', async (request) => {
    request.container = c;
    request.tenantId = tenantId;
    request.user = { userId: studentId, sub: studentId };
  });

  await app.register(academicsRoutes, { prefix: '/api/v1/internal/academics', container: c });
  await app.register(learningRoutes, { prefix: '/api/v1/internal/learning', container: c });

  return { app, tenantId, courseId, studentId, progressRepo };
}

test('End-to-end Quiz + GradeItem + ScoreResult + Override + Progress Separation flow', async () => {
  const { app, courseId, studentId, progressRepo } = await buildTestApp();

  // 1. Create a QUIZ module -> auto-creates grade_item
  const createRes = await app.inject({
    method: 'POST',
    url: `/api/v1/internal/academics/courses/${courseId}/modules`,
    payload: {
      title: 'Outbox Quiz',
      contentType: 'QUIZ',
      quiz: {
        title: 'Outbox Quiz',
        passingType: 'marks',
        passingValue: 15,
        scoringPolicy: 'highest',
        completionRule: 'pass',
        maxAttempts: 3,
        questions: [
          {
            id: 'q1',
            questionType: 'SINGLE_CHOICE',
            title: 'Why Outbox?',
            points: 10,
            explanation: 'Atomic commit.',
            options: [
              { id: 'opt1', key: 'A', label: 'Atomic commit', isCorrect: true },
              { id: 'opt2', key: 'B', label: 'Faster DNS', isCorrect: false }
            ]
          },
          {
            id: 'q2',
            questionType: 'SINGLE_CHOICE',
            title: 'Queue locking?',
            points: 10,
            explanation: 'SKIP LOCKED.',
            options: [
              { id: 'opt3', key: 'A', label: 'SKIP LOCKED', isCorrect: true },
              { id: 'opt4', key: 'B', label: 'DROP TABLE', isCorrect: false }
            ]
          }
        ]
      }
    }
  });
  assert.equal(createRes.statusCode, 201);
  const createdBody = JSON.parse(createRes.payload);
  const moduleId = createdBody.data.id;
  assert.equal(createdBody.data.gradeItem.maxMarks, 20);
  assert.equal(createdBody.data.gradeItem.passingType, 'marks');
  assert.equal(createdBody.data.gradeItem.passingValue, 15);

  // 2. Fetch quiz as student -> answer keys stripped
  const fetchQuizRes = await app.inject({
    method: 'GET',
    url: `/api/v1/internal/learning/quizzes/${moduleId}?studentUserId=${studentId}`
  });
  assert.equal(fetchQuizRes.statusCode, 200);
  const quizData = JSON.parse(fetchQuizRes.payload).data;
  assert.equal(quizData.quiz.questions[0].options[0].isCorrect, undefined);
  assert.equal(quizData.quiz.questions[0].explanation, undefined);

  // 3. Submit failing attempt (10/20 < 15 marks) -> progress NOT marked complete
  const failRes = await app.inject({
    method: 'POST',
    url: `/api/v1/internal/learning/quizzes/${moduleId}/attempts`,
    payload: {
      studentUserId: studentId,
      answers: { q1: ['opt1'], q2: ['opt4'] }
    }
  });
  assert.equal(failRes.statusCode, 201);
  const failBody = JSON.parse(failRes.payload).data;
  assert.equal(failBody.scoreResult.marksEarned, 10);
  assert.equal(failBody.scoreResult.percentage, 50);
  assert.equal(failBody.scoreResult.passed, false);
  const progAfterFail = await progressRepo.findByStudentAndModule(studentId, moduleId);
  assert.equal(progAfterFail, null);

  // 4. Override failing attempt to 16/20 -> passes AND triggers lesson completion
  const overrideRes = await app.inject({
    method: 'POST',
    url: `/api/v1/internal/learning/score-results/${failBody.scoreResult.id}/override`,
    payload: {
      marksEarned: 16,
      feedback: 'Manual adjustment approved'
    }
  });
  assert.equal(overrideRes.statusCode, 201);
  const overrideBody = JSON.parse(overrideRes.payload).data;
  assert.equal(overrideBody.sourceType, 'override');
  assert.equal(overrideBody.passed, true);

  const progAfterOverride = await progressRepo.findByStudentAndModule(studentId, moduleId);
  assert.notEqual(progAfterOverride, null);
  assert.equal(progAfterOverride.status, 'COMPLETED');

  // 5. Gradebook & student summaries reflect the override score
  const gbRes = await app.inject({
    method: 'GET',
    url: `/api/v1/internal/learning/courses/${courseId}/gradebook`
  });
  assert.equal(gbRes.statusCode, 200);
  const gb = JSON.parse(gbRes.payload).data;
  assert.equal(gb.students[0].summary.averagePercentage, 80);

  const mySummaryRes = await app.inject({
    method: 'GET',
    url: `/api/v1/internal/learning/scores/my-summary?studentUserId=${studentId}`
  });
  assert.equal(mySummaryRes.statusCode, 200);
  const summary = JSON.parse(mySummaryRes.payload).data;
  assert.equal(summary.quizzesPassedCount, 1);
  assert.equal(summary.overallAveragePercentage, 80);
});
