-- Metadata-only paired history. Bodies remain in immutable revisions and the exact cut recovery point.
CREATE TABLE IF NOT EXISTS structured_cross_move_history (
 token TEXT PRIMARY KEY,
 source_document_id TEXT NOT NULL REFERENCES structured_documents(document_id) ON DELETE CASCADE,
 target_document_id TEXT NOT NULL REFERENCES structured_documents(document_id) ON DELETE CASCADE,
 recovery_id TEXT NOT NULL REFERENCES structured_recovery_points(recovery_id) ON DELETE CASCADE,
 domain_kind TEXT NOT NULL,
 target_domain_kind TEXT NOT NULL,
 source_revision TEXT NOT NULL,
 target_revision TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('MOVED','UNDONE')),
 epoch INTEGER NOT NULL DEFAULT 0 CHECK(epoch>=0),
 last_request_id TEXT,
 last_intent_digest TEXT,
 last_result_json TEXT,
 CHECK(source_document_id<>target_document_id)
);
CREATE INDEX IF NOT EXISTS structured_cross_history_source ON structured_cross_move_history(source_document_id,source_revision);
CREATE INDEX IF NOT EXISTS structured_cross_history_target ON structured_cross_move_history(target_document_id,target_revision);
