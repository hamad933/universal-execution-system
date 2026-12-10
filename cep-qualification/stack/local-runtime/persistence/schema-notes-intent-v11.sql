-- C40 Controller integration: canonical Notes idempotency journal, migration v11.
-- Must be applied only by the SQLite schema owner, never by NotesProvider.
CREATE TABLE IF NOT EXISTS note_operation_journal (
  operation_id TEXT PRIMARY KEY,
  action TEXT NOT NULL CHECK(action IN ('create','duplicate','merge')),
  intent_digest TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  committed_at TEXT NOT NULL
);
