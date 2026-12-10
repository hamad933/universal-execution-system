-- Causal history navigation must not traverse large content overflow pages.
-- Full history audits and exact revision opens retain complete body verification.
CREATE INDEX IF NOT EXISTS structured_revision_navigation_metadata
 ON structured_revisions(document_id,revision_id,parent_revision_id,content_sha256,reason,committed_at,provenance_json);
