-- Forward-only v14: preserve every immutable W03 publication row while extending
-- the existing internal W03 publication owner to Enterprise.
-- Atomic under the provider startup BEGIN IMMEDIATE transaction. No user rows
-- are dropped or modified; verify count and digests in the migration adapter.
ALTER TABLE w03_published_revisions RENAME TO w03_published_revisions_v12_previous;
CREATE TABLE w03_published_revisions (
 domain TEXT NOT NULL CHECK(domain IN ('scenarios','labs','enterprise')),
 object_id TEXT NOT NULL,
 revision_id TEXT NOT NULL,
 operation_id TEXT NOT NULL,
 definition_json TEXT NOT NULL,
 definition_digest TEXT NOT NULL,
 state_id TEXT NOT NULL,
 slot_kind TEXT NOT NULL DEFAULT 'COMMITTED' CHECK(slot_kind='COMMITTED'),
 working_revision INTEGER NOT NULL,
 source_refs_json TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY(domain,object_id,revision_id),
 UNIQUE(domain,operation_id),
 FOREIGN KEY(domain,state_id,slot_kind,working_revision) REFERENCES domain_working_slot_versions(domain,state_id,slot_kind,revision)
);
INSERT INTO w03_published_revisions SELECT * FROM w03_published_revisions_v12_previous;
DROP TABLE w03_published_revisions_v12_previous;
CREATE TRIGGER w03_publications_no_update BEFORE UPDATE ON w03_published_revisions BEGIN SELECT RAISE(ABORT,'W03_PUBLICATION_IMMUTABLE'); END;
CREATE TRIGGER w03_publications_no_delete BEFORE DELETE ON w03_published_revisions BEGIN SELECT RAISE(ABORT,'W03_PUBLICATION_IMMUTABLE'); END;
