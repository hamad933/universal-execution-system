-- Exact affected reference locators, no routine document/body scan.
CREATE INDEX IF NOT EXISTS note_context_links_document_block_active ON note_context_links(document_id,block_id) WHERE active=1 AND block_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS note_catalog_primary_block_target ON note_catalog(json_extract(binding_json,'$.source.documentId'),json_extract(binding_json,'$.source.blockId')) WHERE json_extract(binding_json,'$.source.blockId') IS NOT NULL;
