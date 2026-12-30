const { BaseRepository } = require('./BaseRepository');
const { DrizzleUserRepository } = require('./DrizzleUserRepository');
const { DrizzleTenantRepository } = require('./DrizzleTenantRepository');
const { DrizzleOrganizationRepository } = require('./DrizzleOrganizationRepository');
const { DrizzleCourseRepository } = require('./DrizzleCourseRepository');
const { DrizzleBatchRepository } = require('./DrizzleBatchRepository');
const { DrizzleLessonModuleRepository } = require('./DrizzleLessonModuleRepository');
const { DrizzleStudentProgressRepository } = require('./DrizzleStudentProgressRepository');
const { DrizzleQuizSubmissionRepository } = require('./DrizzleQuizSubmissionRepository');
const { DrizzleMediaAssetRepository } = require('./DrizzleMediaAssetRepository');
const { DrizzleUserSessionRepository } = require('./DrizzleUserSessionRepository');
const { DrizzlePasswordResetTokenRepository } = require('./DrizzlePasswordResetTokenRepository');
const { DrizzleRoleAssignmentRepository } = require('./DrizzleRoleAssignmentRepository');
const { DrizzleOutboxRepository } = require('./DrizzleOutboxRepository');
const { DrizzleLessonNoteRepository } = require('./DrizzleLessonNoteRepository');
const { DrizzleLessonBookmarkRepository } = require('./DrizzleLessonBookmarkRepository');
const { DrizzleEnrollmentRepository } = require('./DrizzleEnrollmentRepository');
const { DrizzleGradeItemRepository } = require('./DrizzleGradeItemRepository');
const { DrizzleScoreResultRepository } = require('./DrizzleScoreResultRepository');

module.exports = {
  BaseRepository,
  DrizzleUserRepository,
  DrizzleTenantRepository,
  DrizzleOrganizationRepository,
  DrizzleCourseRepository,
  DrizzleBatchRepository,
  DrizzleLessonModuleRepository,
  DrizzleStudentProgressRepository,
  DrizzleQuizSubmissionRepository,
  DrizzleMediaAssetRepository,
  DrizzleUserSessionRepository,
  DrizzlePasswordResetTokenRepository,
  DrizzleRoleAssignmentRepository,
  DrizzleOutboxRepository,
  DrizzleLessonNoteRepository,
  DrizzleLessonBookmarkRepository,
  DrizzleEnrollmentRepository,
  DrizzleGradeItemRepository,
  DrizzleScoreResultRepository
};

