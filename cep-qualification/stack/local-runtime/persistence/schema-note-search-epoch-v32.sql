-- A search sweep reuses admitted metadata only while its actual inputs
-- remain unchanged. The counter follows the same transaction as the rows.
CREATE TABLE note_search_epoch (
  singleton INTEGER PRIMARY KEY CHECK(singleton=1),
  revision INTEGER NOT NULL CHECK(revision>=0)
);
INSERT INTO note_search_epoch VALUES(1,0);


CREATE TRIGGER cep_note_search_note_catalog_insert
AFTER INSERT ON note_catalog
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_catalog_update
AFTER UPDATE OF note_id,document_id,binding_json ON note_catalog
WHEN (OLD.note_id IS NOT NEW.note_id OR OLD.document_id IS NOT NEW.document_id OR OLD.binding_json IS NOT NEW.binding_json)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_catalog_delete
AFTER DELETE ON note_catalog
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collections_insert
AFTER INSERT ON note_collections
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collections_update
AFTER UPDATE OF collection_id,name ON note_collections
WHEN (OLD.collection_id IS NOT NEW.collection_id OR OLD.name IS NOT NEW.name)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collections_delete
AFTER DELETE ON note_collections
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tags_insert
AFTER INSERT ON note_tags
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tags_update
AFTER UPDATE OF tag_id,label ON note_tags
WHEN (OLD.tag_id IS NOT NEW.tag_id OR OLD.label IS NOT NEW.label)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tags_delete
AFTER DELETE ON note_tags
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tag_memberships_insert
AFTER INSERT ON note_tag_memberships
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tag_memberships_update
AFTER UPDATE OF note_id,tag_id ON note_tag_memberships
WHEN (OLD.note_id IS NOT NEW.note_id OR OLD.tag_id IS NOT NEW.tag_id)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tag_memberships_delete
AFTER DELETE ON note_tag_memberships
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tag_assignment_state_insert
AFTER INSERT ON note_tag_assignment_state
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tag_assignment_state_update
AFTER UPDATE OF note_id,tag_id,active ON note_tag_assignment_state
WHEN (OLD.note_id IS NOT NEW.note_id OR OLD.tag_id IS NOT NEW.tag_id OR OLD.active IS NOT NEW.active)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_tag_assignment_state_delete
AFTER DELETE ON note_tag_assignment_state
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_organization_lifecycle_insert
AFTER INSERT ON note_organization_lifecycle
WHEN (NEW.kind IN ('collection','tag'))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_organization_lifecycle_update
AFTER UPDATE OF kind,object_id,active ON note_organization_lifecycle
WHEN (OLD.kind IS NOT NEW.kind OR OLD.object_id IS NOT NEW.object_id OR OLD.active IS NOT NEW.active)
 AND (OLD.kind IN ('collection','tag') OR NEW.kind IN ('collection','tag'))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_organization_lifecycle_delete
AFTER DELETE ON note_organization_lifecycle
WHEN (OLD.kind IN ('collection','tag'))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collection_membership_insert
AFTER INSERT ON note_collection_membership
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collection_membership_update
AFTER UPDATE OF note_id,collection_id ON note_collection_membership
WHEN (OLD.note_id IS NOT NEW.note_id OR OLD.collection_id IS NOT NEW.collection_id)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collection_membership_delete
AFTER DELETE ON note_collection_membership
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collection_assignments_insert
AFTER INSERT ON note_collection_assignments
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collection_assignments_update
AFTER UPDATE OF note_id,collection_id ON note_collection_assignments
WHEN (OLD.note_id IS NOT NEW.note_id OR OLD.collection_id IS NOT NEW.collection_id)
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_note_collection_assignments_delete
AFTER DELETE ON note_collection_assignments
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_document_catalog_insert
AFTER INSERT ON structured_document_catalog
WHEN (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=NEW.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_document_catalog_update
AFTER UPDATE OF document_id,revision_id,title ON structured_document_catalog
WHEN (OLD.document_id IS NOT NEW.document_id OR OLD.revision_id IS NOT NEW.revision_id OR OLD.title IS NOT NEW.title)
 AND (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=OLD.document_id) OR EXISTS(SELECT 1 FROM note_catalog WHERE document_id=NEW.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_document_catalog_delete
AFTER DELETE ON structured_document_catalog
WHEN (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=OLD.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_working_drafts_insert
AFTER INSERT ON structured_working_drafts
WHEN (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=NEW.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_working_drafts_update
AFTER UPDATE OF document_id,base_revision_id,working_revision,content_sha256,dirty ON structured_working_drafts
WHEN (OLD.document_id IS NOT NEW.document_id OR OLD.base_revision_id IS NOT NEW.base_revision_id OR OLD.working_revision IS NOT NEW.working_revision OR OLD.content_sha256 IS NOT NEW.content_sha256 OR OLD.dirty IS NOT NEW.dirty)
 AND (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=OLD.document_id) OR EXISTS(SELECT 1 FROM note_catalog WHERE document_id=NEW.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_working_drafts_delete
AFTER DELETE ON structured_working_drafts
WHEN (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=OLD.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_fragment_heads_insert
AFTER INSERT ON structured_fragment_heads
WHEN (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=NEW.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_fragment_heads_update
AFTER UPDATE OF document_id,scope,revision_id,fragment_count,manifest_sha256,title ON structured_fragment_heads
WHEN (OLD.document_id IS NOT NEW.document_id OR OLD.scope IS NOT NEW.scope OR OLD.revision_id IS NOT NEW.revision_id OR OLD.fragment_count IS NOT NEW.fragment_count OR OLD.manifest_sha256 IS NOT NEW.manifest_sha256 OR OLD.title IS NOT NEW.title)
 AND (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=OLD.document_id) OR EXISTS(SELECT 1 FROM note_catalog WHERE document_id=NEW.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;

CREATE TRIGGER cep_note_search_structured_fragment_heads_delete
AFTER DELETE ON structured_fragment_heads
WHEN (EXISTS(SELECT 1 FROM note_catalog WHERE document_id=OLD.document_id))
BEGIN
  UPDATE note_search_epoch SET revision=revision+1 WHERE singleton=1;
END;
