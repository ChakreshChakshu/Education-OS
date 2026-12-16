const {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  boolean,
  doublePrecision,
  jsonb,
  index,
  uniqueIndex
} = require('../drizzle-bridge');
const { usersTable } = require('./identity.schema');
const { coursesTable, batchesTable } = require('./academics.schema');

// Standard audit column helper
const auditColumns = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  deletedBy: uuid('deleted_by'),
  version: integer('version').notNull().default(1)
};

// 1. Lesson Modules Table
const lessonModulesTable = pgTable(
  'lesson_modules',
  {
    id: uuid('id').primaryKey(),
    courseId: uuid('course_id').notNull().references(() => coursesTable.id),
    title: varchar('title', { length: 255 }).notNull(),
    contentType: varchar('content_type', { length: 50 }).notNull().default('VIDEO'),
    contentUrl: text('content_url'),
    hlsUrl: text('hls_url'),
    isPreview: boolean('is_preview').notNull().default(false),
    quizJson: text('quiz_json'),
    orderIndex: integer('order_index').notNull().default(1),
    status: varchar('status', { length: 50 }).notNull().default('PUBLISHED'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true })
  },
  (table) => ({
    courseIdx: index('idx_lesson_modules_course_id').on(table.courseId)
  })
);

// 2. Student Progress Table
const studentProgressTable = pgTable(
  'student_progress',
  {
    id: uuid('id').primaryKey(),
    studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id),
    batchId: uuid('batch_id').references(() => batchesTable.id),
    lessonModuleId: uuid('lesson_module_id').notNull().references(() => lessonModulesTable.id),
    status: varchar('status', { length: 50 }).notNull().default('COMPLETED'),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    studentIdx: index('idx_sp_student_id').on(table.studentUserId),
    moduleIdx: index('idx_sp_module_id').on(table.lessonModuleId),
    studentLessonUq: uniqueIndex('uq_student_progress_student_lesson').on(table.studentUserId, table.lessonModuleId)
  })
);

// 3. Quiz Submissions Table
const quizSubmissionsTable = pgTable(
  'quiz_submissions',
  {
    id: uuid('id').primaryKey(),
    studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id),
    lessonModuleId: uuid('lesson_module_id').notNull().references(() => lessonModulesTable.id),
    score: doublePrecision('score').notNull(),
    passed: boolean('passed').notNull().default(false),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    studentIdx: index('idx_qs_student_id').on(table.studentUserId),
    moduleIdx: index('idx_qs_module_id').on(table.lessonModuleId),
    studentLessonIdx: index('idx_quiz_submissions_student_lesson').on(table.studentUserId, table.lessonModuleId)
  })
);

const quizAttemptsTable = pgTable('quiz_attempts', {
  id: uuid('id').primaryKey(),
  studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  lessonModuleId: uuid('lesson_module_id').notNull().references(() => lessonModulesTable.id, { onDelete: 'cascade' }),
  quiz: jsonb('quiz').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  receipt: jsonb('receipt')
}, (table) => ({
  studentLessonIdx: index('idx_quiz_attempts_student_lesson').on(table.studentUserId, table.lessonModuleId)
}));

// 4. Lesson Notes Table
const lessonNotesTable = pgTable(
  'lesson_notes',
  {
    id: uuid('id').primaryKey(),
    studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id),
    lessonModuleId: varchar('lesson_module_id', { length: 255 }).notNull(),
    content: text('content').notNull().default(''),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    studentLessonUq: uniqueIndex('uq_lesson_notes_student_module').on(table.studentUserId, table.lessonModuleId),
    studentIdx: index('idx_lesson_notes_student_id').on(table.studentUserId),
    moduleIdx: index('idx_lesson_notes_module_id').on(table.lessonModuleId)
  })
);

// 5. Lesson Bookmarks Table
const lessonBookmarksTable = pgTable(
  'lesson_bookmarks',
  {
    id: uuid('id').primaryKey(),
    studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id),
    lessonModuleId: varchar('lesson_module_id', { length: 255 }).notNull(),
    timestampSeconds: integer('timestamp_seconds').notNull().default(0),
    title: varchar('title', { length: 255 }).notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    studentIdx: index('idx_lesson_bm_student_id').on(table.studentUserId),
    moduleIdx: index('idx_lesson_bm_module_id').on(table.lessonModuleId)
  })
);

const assignmentSubmissionsTable = pgTable('assignment_submissions', {
  id: uuid('id').primaryKey(),
  studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id, { onDelete: 'cascade' }),
  lessonModuleId: uuid('lesson_module_id').notNull().references(() => lessonModulesTable.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  fileSize: integer('file_size').notNull(),
  fileHash: varchar('file_hash', { length: 64 }).notNull(),
  rubric: jsonb('rubric').notNull(),
  passingScore: doublePrecision('passing_score').notNull(),
  grade: jsonb('grade'),
  status: varchar('status', { length: 24 }).notNull().default('PENDING_REVIEW'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  gradedAt: timestamp('graded_at', { withTimezone: true }),
  graderUserId: uuid('grader_user_id').references(() => usersTable.id, { onDelete: 'set null' })
}, (table) => ({
  versionUq: uniqueIndex('assignment_submissions_student_user_id_lesson_module_id_version_key')
    .on(table.studentUserId, table.lessonModuleId, table.version),
  lessonIdx: index('idx_assignment_submissions_lesson').on(table.lessonModuleId, table.submittedAt)
}));

module.exports = {
  lessonModulesTable,
  studentProgressTable,
  quizSubmissionsTable,
  quizAttemptsTable,
  assignmentSubmissionsTable,
  lessonNotesTable,
  lessonBookmarksTable
};

