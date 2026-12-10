-- A rebuildable title projection, bound to the exact committed revision. Bodies
-- and their hashes remain exclusively in structured_revisions.
CREATE TABLE IF NOT EXISTS structured_document_catalog (
 document_id TEXT PRIMARY KEY REFERENCES structured_documents(document_id) ON DELETE CASCADE,
 revision_id TEXT NOT NULL,
 title TEXT,
 FOREIGN KEY(document_id,revision_id) REFERENCES structured_revisions(document_id,revision_id)
);
CREATE TRIGGER IF NOT EXISTS structured_catalog_pointer_update
AFTER UPDATE OF current_revision_id ON structured_documents
WHEN NEW.current_revision_id IS NOT NULL
BEGIN
 INSERT INTO structured_document_catalog(document_id,revision_id,title)
 SELECT NEW.document_id,NEW.current_revision_id,json_extract(content_json,'$.title')
 FROM structured_revisions WHERE document_id=NEW.document_id AND revision_id=NEW.current_revision_id
 ON CONFLICT(document_id) DO UPDATE SET revision_id=excluded.revision_id,title=excluded.title;
END;
CREATE TRIGGER IF NOT EXISTS structured_catalog_content_update
AFTER UPDATE OF content_json ON structured_revisions
WHEN NEW.revision_id=(SELECT current_revision_id FROM structured_documents WHERE document_id=NEW.document_id)
BEGIN
 INSERT INTO structured_document_catalog(document_id,revision_id,title)
 VALUES(NEW.document_id,NEW.revision_id,json_extract(NEW.content_json,'$.title'))
 ON CONFLICT(document_id) DO UPDATE SET revision_id=excluded.revision_id,title=excluded.title;
END;
INSERT OR IGNORE INTO structured_document_catalog(document_id,revision_id,title)
SELECT d.document_id,d.current_revision_id,json_extract(r.content_json,'$.title')
FROM structured_documents d JOIN structured_revisions r
 ON r.document_id=d.document_id AND r.revision_id=d.current_revision_id
WHERE NOT EXISTS(SELECT 1 FROM structured_document_catalog c WHERE c.document_id=d.document_id AND c.revision_id=d.current_revision_id);
