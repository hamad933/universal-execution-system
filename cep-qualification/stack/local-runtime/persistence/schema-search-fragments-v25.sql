-- Derived search projection. Canonical revisions, drafts and their identities remain unchanged.
CREATE VIRTUAL TABLE IF NOT EXISTS structured_fragment_fts USING fts5(
  document_id UNINDEXED, scope UNINDEXED, fragment_key UNINDEXED, content_text,
  tokenize='unicode61'
);
CREATE TABLE IF NOT EXISTS structured_fragment_rows (
  document_id TEXT NOT NULL REFERENCES structured_documents(document_id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('committed','draft','metadata')),
  fragment_key TEXT NOT NULL,
  fts_rowid INTEGER NOT NULL UNIQUE,
  content_sha256 TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  PRIMARY KEY(document_id,scope,fragment_key)
);
CREATE TABLE IF NOT EXISTS structured_fragment_heads (
  document_id TEXT NOT NULL REFERENCES structured_documents(document_id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('committed','draft','metadata')),
  revision_id TEXT NOT NULL,
  fragment_count INTEGER NOT NULL,
  manifest_sha256 TEXT NOT NULL,
  title TEXT NOT NULL,
  PRIMARY KEY(document_id,scope)
);
