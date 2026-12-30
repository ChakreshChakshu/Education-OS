const { Result } = require('../../core');
const { QuizSubmission } = require('../../domain/entities/QuizSubmission');
const { gradeQuiz, studentQuiz } = require('../quiz');

class SubmitQuizUseCase {
  constructor({ quizSubmissionRepository, lessonModuleRepository }) {
    this.quizSubmissionRepository = quizSubmissionRepository;
    this.lessonModuleRepository = lessonModuleRepository;
  }

  async start({ studentUserId, lessonModuleId }) {
    const lesson = await this.lessonModuleRepository.findById(lessonModuleId);
    if (lesson?.contentType !== 'QUIZ') return Result.fail('Target quiz lesson not found.');

    const validation = gradeQuiz(lesson.quiz, {});
    if (validation.error) return Result.fail(validation.error);
    const { maxAttempts, timeLimitMinutes } = studentQuiz(lesson.quiz);
    const attempt = await this.quizSubmissionRepository.startAttempt({
      studentUserId, lessonModuleId, quiz: lesson.quiz, maxAttempts, timeLimitMinutes
    });
    if (!attempt) return Result.fail('No quiz attempts remaining.');

    return Result.ok({
      id: attempt.id,
      quiz: studentQuiz(attempt.quiz),
      startedAt: attempt.started_at,
      expiresAt: attempt.expires_at,
      serverNow: attempt.server_now,
      attemptsRemaining: maxAttempts ? Math.max(0, maxAttempts - attempt.attemptsUsed) : null
    });
  }

  async execute({ studentUserId, lessonModuleId, attemptId, answers, batchId }) {
    const scope = { attemptId, studentUserId, lessonModuleId };
    const attempt = await this.quizSubmissionRepository.findAttempt(scope);
    if (!attempt) return Result.fail('Start the quiz before submitting.');
    if (attempt.receipt) return Result.ok(attempt.receipt);
    if (attempt.expired) return Result.fail('This quiz attempt has expired.');

    const grade = gradeQuiz(attempt.quiz, answers);
    if (grade.error) return Result.fail(grade.error);

    const submissionResult = QuizSubmission.create({
      studentUserId,
      lessonModuleId,
      score: grade.score,
      passingScore: grade.passingScore
    }, attemptId);
    if (submissionResult.isFailure) return submissionResult;

    const submission = submissionResult.getValue();
    const receipt = {
      id: submission.id,
      studentUserId: submission.studentUserId,
      lessonModuleId: submission.lessonModuleId,
      score: submission.score.value,
      passed: submission.passed,
      passingScore: grade.passingScore,
      totalPointsAvailable: grade.totalPointsAvailable,
      totalPointsEarned: grade.totalPointsEarned
    };
    if (await this.quizSubmissionRepository.completeAttempt({ receipt, batchId })) return Result.ok(receipt);

    const concurrent = await this.quizSubmissionRepository.findAttempt(scope);
    return concurrent?.receipt ? Result.ok(concurrent.receipt) : Result.fail('This quiz attempt has expired.');
  }
}

module.exports = { SubmitQuizUseCase };
