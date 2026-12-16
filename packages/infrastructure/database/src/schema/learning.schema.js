const {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  boolean,
  numeric,
  doublePrecision,
  index,
  uniqueIndex
} = require('../drizzle-bridge');
const { tenantsTable, organizationsTable, usersTable } = require('./identity.schema');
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
    moduleIdx: index('idx_sp_module_id').on(table.lessonModuleId)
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
    moduleIdx: index('idx_qs_module_id').on(table.lessonModuleId)
  })
);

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
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    studentIdx: index('idx_lesson_bm_student_id').on(table.studentUserId),
    moduleIdx: index('idx_lesson_bm_module_id').on(table.lessonModuleId)
  })
);

// 6. Grade Item Table
const gradeItemTable = pgTable(
  'grade_item',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenantsTable.id),
    organizationId: uuid('organization_id').references(() => organizationsTable.id),
    courseId: uuid('course_id').notNull().references(() => coursesTable.id),
    itemType: varchar('item_type', { length: 50 }).notNull(),
    sourceRefType: varchar('source_ref_type', { length: 50 }).notNull().default('lesson_module'),
    sourceRefId: uuid('source_ref_id').notNull(),
    title: text('title').notNull(),
    maxMarks: numeric('max_marks', { precision: 8, scale: 2 }).notNull(),
    passingType: varchar('passing_type', { length: 50 }).notNull().default('percentage'),
    passingValue: numeric('passing_value', { precision: 8, scale: 2 }).notNull().default('70'),
    scoringPolicy: varchar('scoring_policy', { length: 50 }).notNull().default('highest'),
    completionRule: varchar('completion_rule', { length: 50 }).notNull().default('pass'),
    isActive: boolean('is_active').notNull().default(true),
    categoryId: uuid('category_id'),
    weight: numeric('weight', { precision: 5, scale: 2 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    sourceUq: uniqueIndex('uq_grade_item_source').on(table.sourceRefType, table.sourceRefId),
    tenantCourseIdx: index('idx_grade_item_tenant_course').on(table.tenantId, table.courseId),
    orgCourseIdx: index('idx_grade_item_org_course').on(table.organizationId, table.courseId)
  })
);

// 7. Score Result Table
const scoreResultTable = pgTable(
  'score_result',
  {
    id: uuid('id').primaryKey(),
    tenantId: uuid('tenant_id').notNull().references(() => tenantsTable.id),
    organizationId: uuid('organization_id').references(() => organizationsTable.id),
    courseId: uuid('course_id').notNull().references(() => coursesTable.id),
    gradeItemId: uuid('grade_item_id').notNull().references(() => gradeItemTable.id),
    studentUserId: uuid('student_user_id').notNull().references(() => usersTable.id),
    attemptNumber: integer('attempt_number').notNull().default(1),
    marksEarned: numeric('marks_earned', { precision: 8, scale: 2 }),
    percentage: numeric('percentage', { precision: 5, scale: 2 }),
    passed: boolean('passed'),
    maxMarks: numeric('max_marks', { precision: 8, scale: 2 }).notNull(),
    passingType: varchar('passing_type', { length: 50 }).notNull(),
    passingValue: numeric('passing_value', { precision: 8, scale: 2 }).notNull(),
    status: varchar('status', { length: 50 }).notNull().default('in_progress'),
    sourceType: varchar('source_type', { length: 50 }).notNull().default('auto'),
    contentVersion: text('content_version'),
    submissionRefId: uuid('submission_ref_id'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    gradedAt: timestamp('graded_at', { withTimezone: true }),
    gradedByUserId: uuid('graded_by_user_id').references(() => usersTable.id),
    feedback: text('feedback'),
    supersedesId: uuid('supersedes_id'),
    isCurrent: boolean('is_current').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (table) => ({
    courseStudentIdx: index('idx_score_course_student').on(table.courseId, table.studentUserId),
    itemStudentIdx: index('idx_score_item_student').on(table.gradeItemId, table.studentUserId),
    tenantIdx: index('idx_score_tenant').on(table.tenantId)
  })
);

module.exports = {
  lessonModulesTable,
  studentProgressTable,
  quizSubmissionsTable,
  lessonNotesTable,
  lessonBookmarksTable,
  gradeItemTable,
  scoreResultTable
};

