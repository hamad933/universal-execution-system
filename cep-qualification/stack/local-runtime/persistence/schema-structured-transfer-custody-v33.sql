-- Current identity custody for committed cross-document moves. Historical
-- preimages and one-use receipts remain in the official recovery store.
CREATE TABLE IF NOT EXISTS structured_transfer_custody (
 document_id TEXT NOT NULL REFERENCES structured_documents(document_id) ON DELETE CASCADE,
 identity_id TEXT NOT NULL,
 origin_document_id TEXT NOT NULL,
 holder_document_id TEXT REFERENCES structured_documents(document_id) ON DELETE SET NULL,
 transfer_token TEXT NOT NULL,
 PRIMARY KEY(document_id,identity_id)
);
CREATE INDEX IF NOT EXISTS structured_transfer_lineage
 ON structured_transfer_custody(origin_document_id,identity_id);
