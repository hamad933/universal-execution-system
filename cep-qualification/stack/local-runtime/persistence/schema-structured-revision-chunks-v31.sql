-- Only new large revisions use this format. Keeping the old row identity
-- preserves the parent chain and receipts without rewriting history.
CREATE TABLE structured_revision_chunks (
  chunk_sha256 TEXT PRIMARY KEY,
  raw_length INTEGER NOT NULL CHECK(raw_length>0),
  encoding TEXT NOT NULL CHECK(encoding IN ('raw','deflate')),
  payload BLOB NOT NULL CHECK(length(payload)>0 AND length(payload)<=raw_length)
);
CREATE TABLE structured_revision_manifests (
  document_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK(byte_length>0),
  PRIMARY KEY(document_id,revision_id),
  FOREIGN KEY(document_id,revision_id) REFERENCES structured_revisions(document_id,revision_id) ON DELETE CASCADE
);
CREATE TABLE structured_revision_parts (
  document_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK(ordinal>=0),
  chunk_sha256 TEXT NOT NULL REFERENCES structured_revision_chunks(chunk_sha256),
  PRIMARY KEY(document_id,revision_id,ordinal),
  FOREIGN KEY(document_id,revision_id) REFERENCES structured_revision_manifests(document_id,revision_id) ON DELETE CASCADE
);
CREATE INDEX structured_revision_parts_by_chunk ON structured_revision_parts(chunk_sha256);
CREATE TRIGGER structured_revision_collect_unreferenced_chunk AFTER DELETE ON structured_revision_parts
BEGIN
  DELETE FROM structured_revision_chunks WHERE chunk_sha256=OLD.chunk_sha256
    AND NOT EXISTS(SELECT 1 FROM structured_revision_parts WHERE chunk_sha256=OLD.chunk_sha256);
END;
