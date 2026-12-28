-- Add TTL expiration and idempotent completion metadata to upload_sessions.
-- Existing rows are preserved without rewriting posts, users, or events.
ALTER TABLE "upload_sessions"
  ADD COLUMN IF NOT EXISTS "expires_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "completed_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "result_json" JSONB;

CREATE INDEX IF NOT EXISTS "idx_upload_sessions_status_expires"
  ON "upload_sessions" ("status", "expires_at");
