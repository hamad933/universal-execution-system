CREATE TABLE IF NOT EXISTS note_collections(collection_id TEXT PRIMARY KEY,parent_id TEXT REFERENCES note_collections(collection_id),name TEXT NOT NULL,manual_order INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS note_catalog(note_id TEXT PRIMARY KEY,document_id TEXT NOT NULL UNIQUE REFERENCES structured_documents(document_id),title TEXT NOT NULL,title_search TEXT NOT NULL,binding_json TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,last_opened_at TEXT, lifecycle TEXT NOT NULL CHECK(lifecycle IN('active','archived','trash')),pinned INTEGER NOT NULL DEFAULT 0,favorite INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1);
CREATE INDEX IF NOT EXISTS note_catalog_state_modified ON note_catalog(lifecycle,updated_at,note_id);
CREATE INDEX IF NOT EXISTS note_catalog_title ON note_catalog(title_search,note_id);
CREATE INDEX IF NOT EXISTS note_catalog_pinned ON note_catalog(pinned,lifecycle,updated_at);
CREATE TABLE IF NOT EXISTS note_collection_membership(note_id TEXT PRIMARY KEY REFERENCES note_catalog(note_id) ON DELETE CASCADE,collection_id TEXT NOT NULL REFERENCES note_collections(collection_id),manual_order INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS note_collection_membership_collection ON note_collection_membership(collection_id,manual_order,note_id);
CREATE TABLE IF NOT EXISTS note_tags(tag_id TEXT PRIMARY KEY,label TEXT NOT NULL,search_value TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS note_tag_memberships(note_id TEXT NOT NULL REFERENCES note_catalog(note_id) ON DELETE CASCADE,tag_id TEXT NOT NULL REFERENCES note_tags(tag_id),PRIMARY KEY(note_id,tag_id));
CREATE INDEX IF NOT EXISTS note_tag_memberships_tag ON note_tag_memberships(tag_id,note_id);
CREATE TABLE IF NOT EXISTS note_smart_views(view_id TEXT PRIMARY KEY,name TEXT NOT NULL,query_json TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS note_relations(note_id TEXT NOT NULL REFERENCES note_catalog(note_id) ON DELETE CASCADE,related_id TEXT NOT NULL REFERENCES note_catalog(note_id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN('RELATED_TO','MERGED_FROM','DUPLICATED_FROM')),provenance_json TEXT NOT NULL,PRIMARY KEY(note_id,related_id,kind),CHECK(note_id<>related_id));
CREATE TABLE IF NOT EXISTS note_merge_provenance(merge_id TEXT PRIMARY KEY,destination_id TEXT NOT NULL REFERENCES note_catalog(note_id) ON DELETE CASCADE,provenance_json TEXT NOT NULL);
CREATE VIRTUAL TABLE IF NOT EXISTS note_metadata_fts USING fts5(note_id UNINDEXED,search_text,tokenize='unicode61');
CREATE TABLE IF NOT EXISTS local_working_states(domain TEXT NOT NULL,state_id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,digest TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(domain,state_id));
CREATE TABLE IF NOT EXISTS local_working_state_versions(domain TEXT NOT NULL,state_id TEXT NOT NULL,revision INTEGER NOT NULL,payload_json TEXT NOT NULL,digest TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(domain,state_id,revision));
CREATE TABLE IF NOT EXISTS sealed_results(result_id TEXT NOT NULL,revision_id TEXT NOT NULL,manifest_digest TEXT NOT NULL,payload_json TEXT NOT NULL,payload_digest TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(result_id,revision_id));
CREATE TABLE IF NOT EXISTS result_aar(result_id TEXT NOT NULL,revision_id TEXT NOT NULL,analysis_revision INTEGER NOT NULL,payload_json TEXT NOT NULL,digest TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(result_id,revision_id),FOREIGN KEY(result_id,revision_id) REFERENCES sealed_results(result_id,revision_id));
CREATE TABLE IF NOT EXISTS result_aar_versions(result_id TEXT NOT NULL,revision_id TEXT NOT NULL,analysis_revision INTEGER NOT NULL,payload_json TEXT NOT NULL,digest TEXT NOT NULL,updated_at TEXT NOT NULL,PRIMARY KEY(result_id,revision_id,analysis_revision),FOREIGN KEY(result_id,revision_id) REFERENCES sealed_results(result_id,revision_id));

-- RQ local read-provider storage. Product presentation reads these rows only through ResearchQualityReadService.
CREATE TABLE IF NOT EXISTS rq_seed_runs(
  profile_id TEXT NOT NULL,
  run_identity TEXT NOT NULL,
  classification TEXT NOT NULL,
  corpus_identity TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(profile_id,run_identity)
);
CREATE TABLE IF NOT EXISTS rq_source_revisions(
  source_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  digest TEXT NOT NULL,
  locator TEXT NOT NULL,
  schema_version TEXT NOT NULL,
  title TEXT NOT NULL,
  label TEXT,
  publisher TEXT,
  status TEXT NOT NULL DEFAULT 'CURRENT',
  excluded INTEGER NOT NULL DEFAULT 0 CHECK(excluded IN(0,1)),
  comparable_json TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  successor_source_id TEXT,
  successor_revision TEXT,
  seed_profile_id TEXT,
  seed_run_identity TEXT,
  PRIMARY KEY(source_id,revision),
  FOREIGN KEY(seed_profile_id,seed_run_identity) REFERENCES rq_seed_runs(profile_id,run_identity) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS rq_source_revisions_seed ON rq_source_revisions(seed_profile_id,seed_run_identity);
CREATE INDEX IF NOT EXISTS rq_source_revisions_status ON rq_source_revisions(status,excluded,source_id,revision);
CREATE TABLE IF NOT EXISTS rq_claims(
  claim_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  scope TEXT NOT NULL,
  text_en TEXT NOT NULL,
  text_ar TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN('SUPPORTED','QUALIFIED','NEEDS_REVIEW','CONFLICT')),
  confidence REAL NOT NULL CHECK(confidence>=0 AND confidence<=1),
  owner TEXT NOT NULL,
  tags_json TEXT NOT NULL,
  seed_profile_id TEXT,
  seed_run_identity TEXT,
  PRIMARY KEY(claim_id,revision),
  FOREIGN KEY(seed_profile_id,seed_run_identity) REFERENCES rq_seed_runs(profile_id,run_identity) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS rq_claims_seed ON rq_claims(seed_profile_id,seed_run_identity);
CREATE INDEX IF NOT EXISTS rq_claims_status ON rq_claims(status,claim_id,revision);
CREATE TABLE IF NOT EXISTS rq_claim_source_relations(
  claim_id TEXT NOT NULL,
  claim_revision TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_revision TEXT NOT NULL,
  relation TEXT NOT NULL CHECK(relation IN('SUPPORTED_BY','QUALIFIED_BY','CONFLICTS_WITH','NEEDS_REVIEW_WITH','EXCLUDED_TRACE')),
  slot TEXT CHECK(slot IN('A','B') OR slot IS NULL),
  anchor_label TEXT,
  seed_profile_id TEXT,
  seed_run_identity TEXT,
  PRIMARY KEY(claim_id,claim_revision,source_id,source_revision,relation),
  FOREIGN KEY(claim_id,claim_revision) REFERENCES rq_claims(claim_id,revision) ON DELETE CASCADE,
  FOREIGN KEY(source_id,source_revision) REFERENCES rq_source_revisions(source_id,revision) ON DELETE CASCADE,
  FOREIGN KEY(seed_profile_id,seed_run_identity) REFERENCES rq_seed_runs(profile_id,run_identity) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS rq_claim_source_relations_source ON rq_claim_source_relations(source_id,source_revision,claim_id);
CREATE INDEX IF NOT EXISTS rq_claim_source_relations_seed ON rq_claim_source_relations(seed_profile_id,seed_run_identity);
