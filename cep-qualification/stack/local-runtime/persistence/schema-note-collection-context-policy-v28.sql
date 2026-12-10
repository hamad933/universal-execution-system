CREATE TABLE IF NOT EXISTS note_collection_context_policy (
  collection_id TEXT PRIMARY KEY REFERENCES note_collections(collection_id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK(mode IN ('inherit', 'extend', 'override')),
  exclusions_json TEXT NOT NULL CHECK(json_valid(exclusions_json) AND json_type(exclusions_json) = 'array')
);
