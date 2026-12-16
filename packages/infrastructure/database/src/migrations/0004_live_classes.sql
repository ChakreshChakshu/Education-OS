CREATE TABLE IF NOT EXISTS live_classes (
  id UUID PRIMARY KEY,
  batch_id UUID NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  title VARCHAR(150) NOT NULL,
  meet_url TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  cancelled_at TIMESTAMPTZ
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_live_classes_batch_schedule
  ON live_classes(batch_id, starts_at) WHERE cancelled_at IS NULL;
