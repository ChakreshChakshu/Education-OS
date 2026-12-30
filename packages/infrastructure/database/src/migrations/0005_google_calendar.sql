ALTER TABLE tenants ADD COLUMN google_calendar_enabled BOOLEAN NOT NULL DEFAULT FALSE;
--> statement-breakpoint
CREATE TABLE google_calendar_connections (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  google_subject TEXT NOT NULL,
  email TEXT NOT NULL,
  encrypted_refresh_token TEXT NOT NULL,
  PRIMARY KEY (tenant_id, user_id),
  UNIQUE (tenant_id, google_subject)
);
--> statement-breakpoint
CREATE TABLE google_calendar_oauth_attempts (
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  state_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, user_id)
);
--> statement-breakpoint
ALTER TABLE live_classes
  ADD COLUMN google_event_id TEXT,
  ADD COLUMN google_host_user_id UUID REFERENCES users(id),
  ADD COLUMN google_host_subject TEXT,
  ADD CONSTRAINT live_classes_google_event_owner CHECK (
    (google_event_id IS NULL AND google_host_user_id IS NULL AND google_host_subject IS NULL)
    OR (google_event_id IS NOT NULL AND google_host_user_id IS NOT NULL AND google_host_subject IS NOT NULL)
  );
