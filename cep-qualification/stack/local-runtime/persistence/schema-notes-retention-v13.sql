-- Additive Notes organization state. Original records/memberships remain durable.
CREATE TABLE IF NOT EXISTS note_organization_lifecycle (
 kind TEXT NOT NULL CHECK(kind IN ('collection','tag','view')),
 object_id TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL,
 PRIMARY KEY(kind,object_id)
);
CREATE TABLE IF NOT EXISTS note_collection_assignments (
 note_id TEXT PRIMARY KEY REFERENCES note_catalog(note_id),
 collection_id TEXT REFERENCES note_collections(collection_id),
 manual_order INTEGER NOT NULL DEFAULT 0 CHECK(manual_order>=0)
);
CREATE TABLE IF NOT EXISTS note_tag_assignment_state (
 note_id TEXT NOT NULL REFERENCES note_catalog(note_id),
 tag_id TEXT NOT NULL REFERENCES note_tags(tag_id),
 active INTEGER NOT NULL CHECK(active IN (0,1)),
 PRIMARY KEY(note_id,tag_id)
);
CREATE TABLE IF NOT EXISTS note_organization_events (
 event_id TEXT PRIMARY KEY, kind TEXT NOT NULL, object_id TEXT NOT NULL,
 note_id TEXT, action TEXT NOT NULL, before_json TEXT NOT NULL,
 after_json TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE VIEW IF NOT EXISTS note_effective_collection_membership AS
 SELECT n.note_id,
  CASE WHEN COALESCE(l.active,1)=0 THEN NULL
       WHEN a.note_id IS NOT NULL THEN a.collection_id ELSE m.collection_id END AS collection_id,
  COALESCE(a.manual_order,m.manual_order,0) AS manual_order
 FROM note_catalog n
 LEFT JOIN note_collection_membership m USING(note_id)
 LEFT JOIN note_collection_assignments a USING(note_id)
 LEFT JOIN note_organization_lifecycle l ON l.kind='collection'
  AND l.object_id=CASE WHEN a.note_id IS NOT NULL THEN a.collection_id ELSE m.collection_id END;
CREATE VIEW IF NOT EXISTS note_effective_tag_memberships AS
 SELECT m.note_id,m.tag_id FROM note_tag_memberships m
 LEFT JOIN note_tag_assignment_state a USING(note_id,tag_id)
 LEFT JOIN note_organization_lifecycle l ON l.kind='tag' AND l.object_id=m.tag_id
 WHERE COALESCE(a.active,1)=1 AND COALESCE(l.active,1)=1;
