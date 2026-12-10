-- Forward-only operational owner migration. Legacy files become import evidence.
CREATE TABLE IF NOT EXISTS operational_owner_states (
 owner TEXT NOT NULL, state_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>=0),
 payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(owner,state_id)
);
CREATE TABLE IF NOT EXISTS operational_imports (
 owner TEXT PRIMARY KEY, source_digest TEXT NOT NULL, imported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_events (
 sequence INTEGER PRIMARY KEY CHECK(sequence>0), event_id TEXT NOT NULL UNIQUE,
 event_hash TEXT NOT NULL, payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_annotations (
 annotation_id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES audit_events(event_id),
 revision INTEGER NOT NULL CHECK(revision>0), payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL,
 UNIQUE(event_id,revision)
);
CREATE INDEX IF NOT EXISTS idx_audit_annotations_event ON audit_annotations(event_id,revision);
CREATE TABLE IF NOT EXISTS health_diagnostics (
 diagnostic_id TEXT PRIMARY KEY, payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL, completed_at TEXT NOT NULL
);
