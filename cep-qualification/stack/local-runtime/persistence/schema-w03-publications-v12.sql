CREATE TABLE IF NOT EXISTS w03_published_revisions (
 domain TEXT NOT NULL CHECK(domain IN ('scenarios','labs')),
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
CREATE TRIGGER IF NOT EXISTS w03_publications_no_update BEFORE UPDATE ON w03_published_revisions BEGIN SELECT RAISE(ABORT,'W03_PUBLICATION_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS w03_publications_no_delete BEFORE DELETE ON w03_published_revisions BEGIN SELECT RAISE(ABORT,'W03_PUBLICATION_IMMUTABLE'); END;
