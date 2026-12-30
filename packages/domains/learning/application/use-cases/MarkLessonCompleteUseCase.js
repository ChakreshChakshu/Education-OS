const { Result } = require('../../core');
const { QuizSubmission } = require('../../domain/entities/QuizSubmission');
const { StudentProgress } = require('../../domain/entities/StudentProgress');

class MarkLessonCompleteUseCase {
  constructor({ studentProgressRepository, lessonModuleRepository, withCompletionLock, onCompletion }) {
    this.studentProgressRepository = studentProgressRepository;
    this.lessonModuleRepository = lessonModuleRepository;
    this.withCompletionLock = withCompletionLock;
    this.onCompletion = onCompletion;
  }

  async execute(dto) {
    const { studentUserId, batchId, lessonModuleId, quizSubmission } = dto;

    const module = await this.lessonModuleRepository.findById(lessonModuleId);
    if (!module) {
      return Result.fail('Lesson module not found.');
    }

    if (module.contentType === 'ASSIGNMENT') {
      return Result.fail('Pass the assignment to complete this lesson.');
    }

    if (module.contentType === 'QUIZ' && (
      !(quizSubmission instanceof QuizSubmission) || !quizSubmission.passed ||
      quizSubmission.studentUserId !== studentUserId || quizSubmission.lessonModuleId !== lessonModuleId
    )) {
      return Result.fail('Pass the quiz to complete this lesson.');
    }

    const save = () => this.saveCompletion({ studentUserId, batchId, lessonModuleId });
    return this.withCompletionLock
      ? this.withCompletionLock(studentUserId, lessonModuleId, save)
      : save();
  }

  async saveCompletion({ studentUserId, batchId, lessonModuleId }) {
    const existingProgress = await this.studentProgressRepository.findByStudentAndModule(
      studentUserId,
      lessonModuleId
    );

    if (existingProgress?.status === 'COMPLETED') {
      await this.onCompletion?.(studentUserId, lessonModuleId);
      return Result.ok({
        id: existingProgress.id,
        studentUserId: existingProgress.studentUserId,
        lessonModuleId: existingProgress.lessonModuleId,
        status: existingProgress.status,
        alreadyCompleted: true
      });
    }

    const progressResult = StudentProgress.create({
      studentUserId,
      batchId,
      lessonModuleId,
      createdAt: existingProgress?.props.createdAt
    }, existingProgress?.id);

    if (progressResult.isFailure) {
      return Result.fail(progressResult.error);
    }

    const progress = progressResult.getValue();
    await this.studentProgressRepository.save(progress);
    await this.onCompletion?.(studentUserId, lessonModuleId);

    return Result.ok({
      id: progress.id,
      studentUserId: progress.studentUserId,
      lessonModuleId: progress.lessonModuleId,
      status: progress.status,
      alreadyCompleted: false
    });
  }
}

module.exports = { MarkLessonCompleteUseCase };
