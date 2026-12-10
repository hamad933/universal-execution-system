CREATE TABLE IF NOT EXISTS user_organization_links (
 surface TEXT NOT NULL,
 link_id TEXT NOT NULL,
 source_node_id TEXT,
 target_node_id TEXT,
 source_collection_id TEXT REFERENCES note_collections(collection_id),
 target_collection_id TEXT REFERENCES note_collections(collection_id),
 kind TEXT NOT NULL,
 payload_json TEXT NOT NULL,
 payload_digest TEXT NOT NULL,
 PRIMARY KEY(surface,link_id),
 FOREIGN KEY(surface,source_node_id) REFERENCES user_organization_nodes(surface,node_id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(surface,target_node_id) REFERENCES user_organization_nodes(surface,node_id) DEFERRABLE INITIALLY DEFERRED,
 CHECK((surface='notes' AND source_collection_id IS NOT NULL AND target_collection_id IS NOT NULL AND source_node_id IS NULL AND target_node_id IS NULL)
 OR (surface IN('library','learn') AND source_node_id IS NOT NULL AND target_node_id IS NOT NULL AND source_collection_id IS NULL AND target_collection_id IS NULL))
);
CREATE INDEX IF NOT EXISTS user_organization_links_source ON user_organization_links(surface,source_node_id);
CREATE INDEX IF NOT EXISTS user_organization_links_target ON user_organization_links(surface,target_node_id);
CREATE INDEX IF NOT EXISTS user_organization_links_collections ON user_organization_links(source_collection_id,target_collection_id);
