CREATE TABLE IF NOT EXISTS note_context_links (
 link_id TEXT PRIMARY KEY,
 note_id TEXT REFERENCES note_catalog(note_id),
 collection_id TEXT REFERENCES note_collections(collection_id),
 surface_id TEXT NOT NULL,
 domain_kind TEXT NOT NULL,
 document_id TEXT REFERENCES structured_documents(document_id),
 state_id TEXT,
 object_id TEXT,
 block_id TEXT,
 target_revision TEXT,
 version INTEGER NOT NULL CHECK(version > 0),
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 provenance_json TEXT NOT NULL,
 CHECK((note_id IS NULL) != (collection_id IS NULL))
);
CREATE INDEX IF NOT EXISTS note_context_links_note ON note_context_links(note_id,active);
CREATE INDEX IF NOT EXISTS note_context_links_collection ON note_context_links(collection_id,active);
CREATE INDEX IF NOT EXISTS note_context_links_target ON note_context_links(surface_id,document_id,object_id,active);
