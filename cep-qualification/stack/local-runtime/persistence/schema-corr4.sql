-- CORR4 v5: one canonical local operational ledger; old JSON/JSONL remain readable predecessors.
CREATE TABLE IF NOT EXISTS backup_operational_attempts (
  attempt_id TEXT PRIMARY KEY NOT NULL,
  package_id TEXT,
  operation TEXT NOT NULL,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  receipt_digest TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backup_attempt_package ON backup_operational_attempts(package_id,updated_at);
CREATE TABLE IF NOT EXISTS backup_operational_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  attempt_id TEXT NOT NULL REFERENCES backup_operational_attempts(attempt_id) ON DELETE RESTRICT,
  event_type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_digest TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_backup_events_attempt ON backup_operational_events(attempt_id,occurred_at);
