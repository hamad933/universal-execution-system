-- Typed context-association receipts use the same Notes operation mechanics.
-- The immutable creation/duplicate/merge journal keeps its original constraints.
CREATE TABLE IF NOT EXISTS note_context_link_operations (
 operation_id TEXT PRIMARY KEY,
 action TEXT NOT NULL CHECK(action='context-link'),
 intent_digest TEXT NOT NULL,
 receipt_json TEXT NOT NULL,
 committed_at TEXT NOT NULL
);
