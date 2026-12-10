-- Materialized causal sequence witness, NOT a replacement for historical
-- revision content. Any mutation outside the proven append invalidates only
-- the affected document. Re-adoption uses the exact existing causal metadata
-- algorithm once, on demand; no whole-database startup audit.
CREATE TABLE IF NOT EXISTS structured_revision_sequence_heads (
  document_id TEXT PRIMARY KEY REFERENCES structured_documents(document_id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL,
  last_sequence INTEGER NOT NULL CHECK(last_sequence BETWEEN 1 AND 99999999)
);
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_revision_insert
AFTER INSERT ON structured_revisions
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (NEW.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_revision_update
AFTER UPDATE ON structured_revisions
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (OLD.document_id,NEW.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_revision_delete
AFTER DELETE ON structured_revisions
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (OLD.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_receipt_insert
AFTER INSERT ON structured_save_requests
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (NEW.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_receipt_update
AFTER UPDATE ON structured_save_requests
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (OLD.document_id,NEW.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_receipt_delete
AFTER DELETE ON structured_save_requests
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (OLD.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_document_insert
AFTER INSERT ON structured_documents
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (NEW.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_document_update
AFTER UPDATE ON structured_documents
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (OLD.document_id,NEW.document_id);
END;
CREATE TRIGGER IF NOT EXISTS structured_sequence_invalidate_document_delete
AFTER DELETE ON structured_documents
BEGIN
  DELETE FROM structured_revision_sequence_heads WHERE document_id IN (OLD.document_id);
END;
