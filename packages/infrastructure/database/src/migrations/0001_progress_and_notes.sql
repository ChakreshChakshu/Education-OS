CREATE TABLE IF NOT EXISTS student_progress_archive (
  original_id UUID PRIMARY KEY,
  row_data JSONB NOT NULL,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint
LOCK TABLE student_progress IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
WITH duplicates AS (
  SELECT id, row_number() OVER (
    PARTITION BY student_user_id, lesson_module_id
    ORDER BY (status = 'COMPLETED') DESC, updated_at DESC, id
  ) AS position
  FROM student_progress
), archived AS (
  INSERT INTO student_progress_archive (original_id, row_data)
  SELECT p.id, to_jsonb(p)
  FROM student_progress p JOIN duplicates d ON d.id = p.id
  WHERE d.position > 1
  ON CONFLICT (original_id) DO NOTHING
  RETURNING original_id
)
DELETE FROM student_progress WHERE id IN (SELECT original_id FROM archived);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_student_progress_student_lesson
  ON student_progress(student_user_id, lesson_module_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS lesson_notes (
  id UUID PRIMARY KEY,
  student_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_module_id VARCHAR(255) NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_lesson_notes_student_module
  ON lesson_notes(student_user_id, lesson_module_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS lesson_bookmarks (
  id UUID PRIMARY KEY,
  student_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_module_id VARCHAR(255) NOT NULL,
  timestamp_seconds INTEGER NOT NULL DEFAULT 0,
  title VARCHAR(255) NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
--> statement-breakpoint
ALTER TABLE lesson_bookmarks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_lesson_bm_student_id
  ON lesson_bookmarks(student_user_id);
