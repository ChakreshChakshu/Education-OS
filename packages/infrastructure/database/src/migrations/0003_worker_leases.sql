ALTER TABLE jobs ADD COLUMN IF NOT EXISTS lease_until TIMESTAMPTZ;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_jobs_running_lease ON jobs (lease_until)
  WHERE status = 'RUNNING';
