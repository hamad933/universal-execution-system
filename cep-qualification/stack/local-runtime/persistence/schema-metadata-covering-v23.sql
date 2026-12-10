-- Metadata after a large overflow payload must be read from a covering index,
-- rather than traversing that payload merely to locate a trailing column.
CREATE INDEX IF NOT EXISTS structured_working_draft_metadata
 ON structured_working_drafts(document_id,dirty,base_revision_id);
CREATE INDEX IF NOT EXISTS domain_working_slot_metadata
 ON domain_working_slots(domain,slot_kind,updated_at DESC,state_id,revision,digest);
