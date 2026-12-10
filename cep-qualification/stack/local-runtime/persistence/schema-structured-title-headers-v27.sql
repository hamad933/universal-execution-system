-- New revisions publish their title alongside the immutable body. The current
-- title projection can then open JSON whose depth exceeds SQLite JSON1.
-- Existing revision bodies, digests, titles and catalog rows remain in place.
CREATE TABLE IF NOT EXISTS structured_revision_titles (
 document_id TEXT NOT NULL,
 revision_id TEXT NOT NULL,
 content_sha256 TEXT NOT NULL,
 title TEXT,
 PRIMARY KEY(document_id,revision_id),
 FOREIGN KEY(document_id,revision_id) REFERENCES structured_revisions(document_id,revision_id) ON DELETE CASCADE
);
DROP TRIGGER IF EXISTS structured_catalog_pointer_update;
DROP TRIGGER IF EXISTS structured_catalog_content_update;
CREATE TRIGGER structured_catalog_pointer_update
AFTER UPDATE OF current_revision_id ON structured_documents
WHEN NEW.current_revision_id IS NOT NULL
BEGIN
 INSERT INTO structured_document_catalog(document_id,revision_id,title)
 SELECT r.document_id,r.revision_id,
   CASE WHEN h.document_id IS NULL THEN json_extract(r.content_json,'$.title') ELSE h.title END
 FROM structured_revisions r LEFT JOIN structured_revision_titles h
   ON h.document_id=r.document_id AND h.revision_id=r.revision_id AND h.content_sha256=r.content_sha256
 WHERE r.document_id=NEW.document_id AND r.revision_id=NEW.current_revision_id
 ON CONFLICT(document_id) DO UPDATE SET revision_id=excluded.revision_id,title=excluded.title;
END;
CREATE TRIGGER structured_catalog_content_update
AFTER UPDATE OF content_json ON structured_revisions
WHEN NEW.revision_id=(SELECT current_revision_id FROM structured_documents WHERE document_id=NEW.document_id)
BEGIN
 INSERT INTO structured_document_catalog(document_id,revision_id,title)
 VALUES(NEW.document_id,NEW.revision_id,CASE
   WHEN NEW.content_json IS OLD.content_json AND EXISTS(
     SELECT 1 FROM structured_revision_titles h WHERE h.document_id=NEW.document_id AND h.revision_id=NEW.revision_id AND h.content_sha256=NEW.content_sha256
   ) THEN (SELECT h.title FROM structured_revision_titles h WHERE h.document_id=NEW.document_id AND h.revision_id=NEW.revision_id)
   ELSE json_extract(NEW.content_json,'$.title')
 END)
 ON CONFLICT(document_id) DO UPDATE SET revision_id=excluded.revision_id,title=excluded.title;
END;
