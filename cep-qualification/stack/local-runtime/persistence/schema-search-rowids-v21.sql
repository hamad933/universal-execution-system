-- FTS5 UNINDEXED identity columns are not B-tree lookup indexes. Keep a small
-- provider-owned locator so one edit does not scan all retained body content.
CREATE TABLE IF NOT EXISTS structured_search_rowids (
 document_id TEXT PRIMARY KEY REFERENCES structured_documents(document_id) ON DELETE CASCADE,
 fts_rowid INTEGER NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS note_search_rowids (
 note_id TEXT PRIMARY KEY REFERENCES note_catalog(note_id) ON DELETE CASCADE,
 fts_rowid INTEGER NOT NULL UNIQUE
);
INSERT OR IGNORE INTO structured_search_rowids(document_id,fts_rowid)
SELECT f.document_id,f.rowid FROM structured_fts f JOIN structured_documents d
 ON d.document_id=f.document_id AND d.current_revision_id=f.revision_id
WHERE NOT EXISTS(SELECT 1 FROM structured_search_rowids p WHERE p.document_id=f.document_id);
INSERT OR IGNORE INTO note_search_rowids(note_id,fts_rowid)
SELECT f.note_id,f.rowid FROM note_metadata_fts f JOIN note_catalog n ON n.note_id=f.note_id
WHERE NOT EXISTS(SELECT 1 FROM note_search_rowids p WHERE p.note_id=f.note_id);
