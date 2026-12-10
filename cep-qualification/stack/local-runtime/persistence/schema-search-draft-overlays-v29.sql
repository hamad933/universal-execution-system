-- A draft index may contain only physical content overrides. The existing
-- draft head manifest remains the digest of those stored rows. This marker
-- binds the effective projection to the exact full committed head.
CREATE TABLE IF NOT EXISTS structured_fragment_draft_overlays (
  document_id TEXT PRIMARY KEY REFERENCES structured_documents(document_id) ON DELETE CASCADE,
  base_revision_id TEXT NOT NULL,
  base_manifest_sha256 TEXT NOT NULL,
  draft_revision_id TEXT NOT NULL,
  effective_fragment_count INTEGER NOT NULL CHECK(effective_fragment_count>=1)
);
