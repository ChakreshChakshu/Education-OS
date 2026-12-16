CREATE TABLE IF NOT EXISTS assignment_submissions (
  id UUID PRIMARY KEY,
  student_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_module_id UUID NOT NULL REFERENCES lesson_modules(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  file_name VARCHAR(255) NOT NULL,
  file_size INTEGER NOT NULL CHECK (file_size > 0),
  file_hash VARCHAR(64) NOT NULL,
  rubric JSONB NOT NULL,
  passing_score DOUBLE PRECISION NOT NULL CHECK (passing_score BETWEEN 0 AND 100),
  grade JSONB,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING_REVIEW'
    CHECK (status IN ('PENDING_REVIEW', 'REVISION_REQUESTED', 'GRADED')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  graded_at TIMESTAMPTZ,
  grader_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (student_user_id, lesson_module_id, version)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_assignment_submissions_lesson
  ON assignment_submissions(lesson_module_id, submitted_at DESC);
