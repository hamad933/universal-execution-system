-- Current indexed projection of revisioned organization slots; history/CAS stays
-- with DomainWorkingStateProvider. Rebuilt transactionally from the same receipt.
CREATE TABLE IF NOT EXISTS user_organization_epochs (
 surface TEXT PRIMARY KEY CHECK(surface IN ('library','learn','notes')),
 revision INTEGER NOT NULL, digest TEXT
);
CREATE TABLE IF NOT EXISTS user_organization_nodes (
 surface TEXT NOT NULL,
 node_id TEXT NOT NULL,
 parent_node_id TEXT,
 note_collection_id TEXT REFERENCES note_collections(collection_id),
 kind TEXT NOT NULL,
 document_id TEXT REFERENCES structured_documents(document_id),
 note_id TEXT REFERENCES note_catalog(note_id),
 sibling_order INTEGER NOT NULL CHECK(sibling_order >= 0),
 sequence INTEGER NOT NULL,
 archived INTEGER NOT NULL CHECK(archived IN (0,1)),
 payload_json TEXT NOT NULL,
 payload_digest TEXT NOT NULL,
 PRIMARY KEY(surface,node_id),
 FOREIGN KEY(surface,parent_node_id) REFERENCES user_organization_nodes(surface,node_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX IF NOT EXISTS user_organization_parent ON user_organization_nodes(surface,parent_node_id,archived,sibling_order,node_id);
CREATE INDEX IF NOT EXISTS user_organization_note_collection ON user_organization_nodes(note_collection_id,archived,sibling_order);
CREATE INDEX IF NOT EXISTS user_organization_document ON user_organization_nodes(document_id);
CREATE INDEX IF NOT EXISTS user_organization_note ON user_organization_nodes(note_id);
