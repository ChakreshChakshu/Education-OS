ALTER TABLE role_assignments ADD COLUMN IF NOT EXISTS status VARCHAR(50) NOT NULL DEFAULT 'ACTIVE';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_role_assignments_status ON role_assignments(tenant_id, user_id, status);
