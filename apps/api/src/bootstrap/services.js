const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const {
  identityDomain,
  academicsDomain,
  learningDomain,
  mediaDomain,
  infraDatabase,
  infraStorage,
  infraMail
} = require('./domain-bridge');

const {
  RegisterUserUseCase,
  CreateTenantUseCase,
  LoginUserUseCase,
  RefreshTokenUseCase,
  LogoutUseCase,
  UpdateUserProfileUseCase,
  ChangePasswordUseCase,
  UpdateTenantSettingsUseCase
} = identityDomain.application;
const { CreateCourseUseCase, CreateBatchUseCase } = academicsDomain.application;
const {
  MarkLessonCompleteUseCase,
  SubmitQuizUseCase,
  SaveLessonNoteUseCase,
  GetLessonNoteUseCase,
  CreateLessonBookmarkUseCase,
  GetLessonBookmarksUseCase,
  DeleteLessonBookmarkUseCase,
  EnrollStudentUseCase,
  GetTenantEnrollmentsUseCase,
  UpdateEnrollmentStatusUseCase
} = learningDomain.application;
const { CreatePresignedUploadUrlUseCase, ConfirmMediaUploadUseCase } = mediaDomain.application;

const {
  DrizzleUserRepository,
  DrizzleTenantRepository,
  DrizzleOrganizationRepository,
  DrizzleCourseRepository,
  DrizzleBatchRepository,
  DrizzleLessonModuleRepository,
  DrizzleStudentProgressRepository,
  DrizzleQuizSubmissionRepository,
  DrizzleLessonNoteRepository,
  DrizzleLessonBookmarkRepository,
  DrizzleEnrollmentRepository,
  DrizzleMediaAssetRepository,
  DrizzleUserSessionRepository,
  DrizzlePasswordResetTokenRepository,
  DrizzleRoleAssignmentRepository,
  DrizzleOutboxRepository,
  DrizzleGradeItemRepository,
  DrizzleScoreResultRepository,
  DatabaseClient,
  seedRbacDefaults,
  refreshEnrollmentProgress
} = infraDatabase;

const { LocalStorageProvider, R2StorageProvider } = infraStorage;

function registerServices(container, { databaseClient, signingSecret } = {}) {
  const jwtSecret = signingSecret || process.env.JWT_SECRET || (process.env.NODE_ENV === 'test'
    ? require('node:crypto').randomBytes(32).toString('hex')
    : null);
  if (!jwtSecret) throw new Error('JWT_SECRET environment variable is required.');

  // Health Service
  container.register('HealthService', () => ({
    getHealth: () => ({ status: 'ok', timestamp: new Date() })
  }));

  // Password Hasher & Token Services
  const passwordHasher = {
    hash: async (password) => bcrypt.hash(password, 10),
    compare: async (password, hash) => {
      if (typeof hash !== 'string' || !/^\$2[aby]\$/.test(hash)) return false;
      return bcrypt.compare(password, hash);
    }
  };

  const tokenService = {
    generateToken: (payload, options = {}) =>
      jwt.sign(payload, jwtSecret, { algorithm: 'HS256', expiresIn: options.expiresIn || '15m' }),
    verifyToken: (token) => {
      try {
        return jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
      } catch (err) {
        return null;
      }
    }
  };

  container.register('PasswordHasher', () => passwordHasher);
  container.register('TokenService', () => tokenService);

  // Database Client Instance
  const dbClient = databaseClient || new DatabaseClient({
    connectionString: process.env.DATABASE_URL
  });
  container.register('DatabaseClient', () => dbClient);

  // Best-effort RBAC bootstrap: seeds default roles/permissions if the tables are reachable
  // and empty. Non-fatal — the app must still boot when DATABASE_URL isn't configured (local dev).
  if (!databaseClient) seedRbacDefaults(dbClient).catch((err) => {
    console.warn('[RBAC Seed] Skipped — could not seed default roles/permissions:', err.message);
  });

  // Register fallback storage only when registerProviders() was not called (e.g. test fixtures)
  if (!container.has?.('StorageProvider')) {
    container.register('StorageProvider', () => {
      if (process.env.R2_BUCKET_NAME || process.env.R2_ACCOUNT_ID) {
        return new R2StorageProvider({
          accountId: process.env.R2_ACCOUNT_ID,
          accessKeyId: process.env.R2_ACCESS_KEY_ID,
          secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
          bucketName: process.env.R2_BUCKET_NAME,
          publicDomain: process.env.R2_PUBLIC_DOMAIN
        });
      }
      if (process.env.NODE_ENV === 'production') {
        throw new Error('[StorageProvider FATAL] Cloudflare R2 credentials are required in production.');
      }
      return new LocalStorageProvider({ uploadDir: './uploads' });
    });
  }

  if (!container.has?.('PrivateStorageProvider')) {
    container.register('PrivateStorageProvider', () => {
      if (!process.env.R2_BUCKET_NAME && !process.env.R2_ACCOUNT_ID && !process.env.R2_PRIVATE_BUCKET_NAME) {
        if (process.env.NODE_ENV === 'production') {
          throw new Error('[PrivateStorageProvider FATAL] Cloudflare R2 credentials are required in production.');
        }
        return new LocalStorageProvider({ uploadDir: './uploads' });
      }
      const bucketName = process.env.R2_PRIVATE_BUCKET_NAME;
      if (!bucketName || (bucketName === process.env.R2_BUCKET_NAME && (process.env.R2_PUBLIC_DOMAIN || process.env.MEDIA_CDN_URL))) {
        throw new Error('Configure R2_PRIVATE_BUCKET_NAME for private uploads.');
      }
      return new R2StorageProvider({ bucketName, privateUrls: true });
    });
  }

  // Mail Provider: Resend Email Provider
  container.register('MailProvider', () => {
    const { ResendMailProvider } = infraMail || require('../../../../packages/infrastructure/mail/src');
    return new ResendMailProvider({
      apiKey: process.env.RESEND_API_KEY,
      fromEmail: process.env.RESEND_FROM_EMAIL || 'EducationOS <onboarding@resend.dev>'
    });
  });

  // Identity Repositories
  container.register('UserRepository', () => new DrizzleUserRepository(dbClient));
  container.register('TenantRepository', () => new DrizzleTenantRepository(dbClient));
  container.register('OrganizationRepository', () => new DrizzleOrganizationRepository(dbClient));
  container.register('UserSessionRepository', () => new DrizzleUserSessionRepository(dbClient));
  container.register('PasswordResetTokenRepository', () => new DrizzlePasswordResetTokenRepository(dbClient));
  container.register('RoleAssignmentRepository', () => new DrizzleRoleAssignmentRepository(dbClient));

  // Academics Repositories
  container.register('CourseRepository', () => new DrizzleCourseRepository(dbClient));
  container.register('BatchRepository', () => new DrizzleBatchRepository(dbClient));

  // Learning Repositories
  container.register('LessonModuleRepository', () => new DrizzleLessonModuleRepository(dbClient));
  container.register('StudentProgressRepository', () => new DrizzleStudentProgressRepository(dbClient));
  container.register('QuizSubmissionRepository', () => new DrizzleQuizSubmissionRepository(dbClient));
  container.register('LessonNoteRepository', () => new DrizzleLessonNoteRepository(dbClient));
  container.register('LessonBookmarkRepository', () => new DrizzleLessonBookmarkRepository(dbClient));
  container.register('EnrollmentRepository', () => new DrizzleEnrollmentRepository(dbClient));
  container.register('GradeItemRepository', () => new DrizzleGradeItemRepository(dbClient));
  container.register('ScoreResultRepository', () => new DrizzleScoreResultRepository(dbClient));

  // Media Repositories
  container.register('MediaAssetRepository', () => new DrizzleMediaAssetRepository(dbClient));

  // Queue & Outbox Repositories
  container.register('OutboxRepository', () => new DrizzleOutboxRepository(dbClient));

  // Identity Use Cases
  container.register(
    'RegisterUserUseCase',
    (c) =>
      new RegisterUserUseCase({
        userRepository: c.resolve('UserRepository'),
        passwordHasher: c.resolve('PasswordHasher')
      })
  );

  container.register(
    'LoginUserUseCase',
    (c) =>
      new LoginUserUseCase({
        userRepository: c.resolve('UserRepository'),
        passwordHasher: c.resolve('PasswordHasher'),
        tokenService: c.resolve('TokenService'),
        userSessionRepository: c.resolve('UserSessionRepository'),
        roleAssignmentRepository: c.resolve('RoleAssignmentRepository')
      })
  );

  container.register(
    'RefreshTokenUseCase',
    (c) =>
      new RefreshTokenUseCase({
        userSessionRepository: c.resolve('UserSessionRepository'),
        userRepository: c.resolve('UserRepository'),
        tokenService: c.resolve('TokenService')
      })
  );

  container.register(
    'LogoutUseCase',
    (c) =>
      new LogoutUseCase({
        userSessionRepository: c.resolve('UserSessionRepository')
      })
  );

  container.register(
    'CreateTenantUseCase',
    (c) =>
      new CreateTenantUseCase({
        tenantRepository: c.resolve('TenantRepository'),
        userRepository: c.resolve('UserRepository'),
        organizationRepository: c.resolve('OrganizationRepository'),
        roleAssignmentRepository: c.resolve('RoleAssignmentRepository'),
        transaction: (work) => dbClient.transaction(work)
      })
  );

  container.register(
    'UpdateUserProfileUseCase',
    (c) =>
      new UpdateUserProfileUseCase({
        userRepository: c.resolve('UserRepository')
      })
  );

  container.register(
    'ChangePasswordUseCase',
    (c) =>
      new ChangePasswordUseCase({
        userRepository: c.resolve('UserRepository'),
        passwordHasher: c.resolve('PasswordHasher'),
        userSessionRepository: c.resolve('UserSessionRepository'),
        transaction: (work) => dbClient.transaction(work)
      })
  );

  container.register(
    'UpdateTenantSettingsUseCase',
    (c) =>
      new UpdateTenantSettingsUseCase({
        tenantRepository: c.resolve('TenantRepository')
      })
  );

  // Academics Use Cases
  container.register(
    'CreateCourseUseCase',
    (c) =>
      new CreateCourseUseCase({
        courseRepository: c.resolve('CourseRepository')
      })
  );

  container.register(
    'CreateBatchUseCase',
    (c) =>
      new CreateBatchUseCase({
        batchRepository: c.resolve('BatchRepository'),
        courseRepository: c.resolve('CourseRepository')
      })
  );

  // Learning Use Cases
  container.register(
    'MarkLessonCompleteUseCase',
    (c) =>
      new MarkLessonCompleteUseCase({
        studentProgressRepository: c.resolve('StudentProgressRepository'),
        lessonModuleRepository: c.resolve('LessonModuleRepository'),
        onCompletion: (studentId, lessonId) => refreshEnrollmentProgress(dbClient, studentId, lessonId),
        withCompletionLock: (studentUserId, lessonModuleId, save) => dbClient.transaction(async (client) => {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [studentUserId, lessonModuleId]);
          return save();
        })
      })
  );

  container.register(
    'SubmitQuizUseCase',
    (c) =>
      new SubmitQuizUseCase({
        quizSubmissionRepository: c.resolve('QuizSubmissionRepository'),
        lessonModuleRepository: c.resolve('LessonModuleRepository')
      })
  );

  container.register(
    'SaveLessonNoteUseCase',
    (c) =>
      new SaveLessonNoteUseCase({
        lessonNoteRepository: c.resolve('LessonNoteRepository'),
        lessonModuleRepository: c.resolve('LessonModuleRepository')
      })
  );

  container.register(
    'GetLessonNoteUseCase',
    (c) =>
      new GetLessonNoteUseCase({
        lessonNoteRepository: c.resolve('LessonNoteRepository')
      })
  );

  container.register(
    'CreateLessonBookmarkUseCase',
    (c) =>
      new CreateLessonBookmarkUseCase({
        lessonBookmarkRepository: c.resolve('LessonBookmarkRepository')
      })
  );

  container.register(
    'GetLessonBookmarksUseCase',
    (c) =>
      new GetLessonBookmarksUseCase({
        lessonBookmarkRepository: c.resolve('LessonBookmarkRepository')
      })
  );

  container.register(
    'DeleteLessonBookmarkUseCase',
    (c) =>
      new DeleteLessonBookmarkUseCase({
        lessonBookmarkRepository: c.resolve('LessonBookmarkRepository')
      })
  );

  container.register(
    'EnrollStudentUseCase',
    (c) =>
      new EnrollStudentUseCase({
        enrollmentRepository: c.resolve('EnrollmentRepository'),
        userRepository: c.resolve('UserRepository'),
        roleAssignmentRepository: c.resolve('RoleAssignmentRepository'),
        tokenService: c.resolve('TokenService')
      })
  );

  container.register(
    'GetTenantEnrollmentsUseCase',
    (c) =>
      new GetTenantEnrollmentsUseCase({
        enrollmentRepository: c.resolve('EnrollmentRepository')
      })
  );

  container.register(
    'UpdateEnrollmentStatusUseCase',
    (c) =>
      new UpdateEnrollmentStatusUseCase({
        enrollmentRepository: c.resolve('EnrollmentRepository')
      })
  );

  // Media Use Cases
  container.register(
    'CreatePresignedUploadUrlUseCase',
    (c) =>
      new CreatePresignedUploadUrlUseCase({
        mediaAssetRepository: c.resolve('MediaAssetRepository'),
        storageProvider: c.resolve('PrivateStorageProvider')
      })
  );

  container.register(
    'ConfirmMediaUploadUseCase',
    (c) =>
      new ConfirmMediaUploadUseCase({
        mediaAssetRepository: c.resolve('MediaAssetRepository'),
        storageProvider: c.resolve('PrivateStorageProvider')
      })
  );
}

module.exports = { registerServices };
