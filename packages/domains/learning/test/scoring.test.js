const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');

const { ScoringService } = require('../application');
const {
  DrizzleGradeItemRepository,
  DrizzleScoreResultRepository
} = require('../../../infrastructure/database/src');

test('ScoringService strips answer keys and explanations for students', () => {
  const quiz = {
    title: 'DDD Basics',
    passingType: 'marks',
    passingValue: 15,
    shuffleOptions: false,
    questions: [
      {
        id: 'q1',
        questionType: 'SINGLE_CHOICE',
        title: 'What enforces invariants?',
        points: 10,
        explanation: 'Aggregate Root does.',
        options: [
          { id: 'opt1', key: 'A', label: 'Aggregate Root', isCorrect: true },
          { id: 'opt2', key: 'B', label: 'Controller', isCorrect: false }
        ]
      }
    ]
  };

  const stripped = ScoringService.stripQuizForStudent(quiz);
  assert.equal(stripped.questions.length, 1);
  assert.equal(stripped.questions[0].explanation, undefined);
  assert.equal(stripped.questions[0].options[0].isCorrect, undefined);
  assert.equal(stripped.passingType, 'marks');
  assert.equal(stripped.passingValue, 15);
});

test('ScoringService evaluates answers against passing_type marks vs percentage', () => {
  const quiz = {
    title: 'Arch Quiz',
    questions: [
      {
        id: 'q1',
        questionType: 'SINGLE_CHOICE',
        title: 'Q1',
        points: 10,
        options: [
          { id: 'a', label: 'Yes', isCorrect: true },
          { id: 'b', label: 'No', isCorrect: false }
        ]
      },
      {
        id: 'q2',
        questionType: 'MULTIPLE_CHOICE',
        title: 'Q2',
        points: 20,
        options: [
          { id: 'c', label: 'C', isCorrect: true },
          { id: 'd', label: 'D', isCorrect: true },
          { id: 'e', label: 'E', isCorrect: false }
        ]
      }
    ]
  };

  const resMarks = ScoringService.evaluateQuizAnswers({
    quizConfig: quiz,
    answers: { q1: ['a'], q2: ['c'] }, // 10/30 = 33.33%
    gradeItem: { maxMarks: 30, passingType: 'marks', passingValue: 10 }
  });
  assert.equal(resMarks.marksEarned, 10);
  assert.equal(resMarks.maxMarks, 30);
  assert.equal(resMarks.passed, true);

  const resFull = ScoringService.evaluateQuizAnswers({
    quizConfig: quiz,
    answers: { q1: ['a'], q2: ['c', 'd'] },
    gradeItem: { maxMarks: 30, passingType: 'percentage', passingValue: 80 }
  });
  assert.equal(resFull.marksEarned, 30);
  assert.equal(resFull.percentage, 100);
  assert.equal(resFull.passed, true);
});

test('DrizzleGradeItemRepository & DrizzleScoreResultRepository handle attempts, overrides, and highest policy', async () => {
  const gradeItemRepo = new DrizzleGradeItemRepository();
  const scoreRepo = new DrizzleScoreResultRepository();

  const tenantId = crypto.randomUUID();
  const courseId = crypto.randomUUID();
  const moduleId = crypto.randomUUID();
  const studentId = crypto.randomUUID();
  const instructorId = crypto.randomUUID();

  const gi = await gradeItemRepo.upsertFromSource({
    tenantId,
    courseId,
    itemType: 'quiz',
    sourceRefType: 'lesson_module',
    sourceRefId: moduleId,
    title: 'Quiz 1',
    maxMarks: 20,
    passingType: 'percentage',
    passingValue: 70,
    scoringPolicy: 'highest',
    completionRule: 'pass',
    isActive: true
  });

  const att1 = await scoreRepo.createAttemptResult({
    tenantId,
    courseId,
    gradeItemId: gi.id,
    studentUserId: studentId,
    marksEarned: 10,
    percentage: 50,
    passed: false,
    maxMarks: 20,
    passingType: 'percentage',
    passingValue: 70,
    status: 'graded',
    sourceType: 'auto'
  });
  assert.equal(att1.attemptNumber, 1);

  const att2 = await scoreRepo.createAttemptResult({
    tenantId,
    courseId,
    gradeItemId: gi.id,
    studentUserId: studentId,
    marksEarned: 16,
    percentage: 80,
    passed: true,
    maxMarks: 20,
    passingType: 'percentage',
    passingValue: 70,
    status: 'graded',
    sourceType: 'auto'
  });
  assert.equal(att2.attemptNumber, 2);

  // Override attempt 1 to 18/20 (90%)
  const ovr = await scoreRepo.createOverride({
    targetScoreResultId: att1.id,
    marksEarned: 18,
    percentage: 90,
    passed: true,
    gradedByUserId: instructorId,
    feedback: 'Partial credit granted'
  });
  assert.equal(ovr.supersedesId, att1.id);
  assert.equal(ovr.isCurrent, true);
  assert.equal(ovr.sourceType, 'override');

  const oldAtt1 = await scoreRepo.findById(att1.id);
  assert.equal(oldAtt1.isCurrent, false);

  const all = await scoreRepo.findByGradeItemAndStudent(gi.id, studentId);
  const effective = ScoringService.resolveEffectiveScore(all, gi);
  assert.equal(effective.id, ovr.id);
  assert.equal(effective.marksEarned, 18);

  // Exclude override -> att2 (80%) becomes effective under highest policy
  await scoreRepo.updateStatus(ovr.id, { status: 'excluded', gradedByUserId: instructorId });
  const afterExclude = await scoreRepo.findByGradeItemAndStudent(gi.id, studentId);
  const effectiveAfterExclude = ScoringService.resolveEffectiveScore(afterExclude, gi);
  assert.equal(effectiveAfterExclude.id, att2.id);
  assert.equal(effectiveAfterExclude.percentage, 80);
});
