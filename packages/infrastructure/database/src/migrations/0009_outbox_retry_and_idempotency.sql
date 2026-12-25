ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_outbox_pending_available ON outbox_events(status, available_at, created_at);
--> statement-breakpoint
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_jobs_active_idempotency ON jobs(idempotency_key) WHERE idempotency_key IS NOT NULL AND status IN ('PENDING', 'RUNNING', 'COMPLETED');
