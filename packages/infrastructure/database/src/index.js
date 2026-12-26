const { refreshEnrollmentProgress } = require('./repositories/DrizzleEnrollmentRepository');
const { DatabaseClient } = require('./client');
const schema = require('./schema');
const { runMigrations } = require('./migrations');
const {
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
} = require('./repositories');
const { seedDatabase, seedRbacDefaults } = require('./seed');
const { executeTransaction } = require('./transactions');

class DatabaseProvider {
  constructor(config = {}) {
    this.client = new DatabaseClient(config);
  }

  async connect() {
    await this.client.connect();
  }

  async disconnect() {
    await this.client.disconnect();
  }
}

module.exports = {
  refreshEnrollmentProgress,
  DatabaseProvider,
  DatabaseClient,
  schema,
  runMigrations,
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
  DrizzleScoreResultRepository,
  seedDatabase,
  seedRbacDefaults,
  executeTransaction
};
