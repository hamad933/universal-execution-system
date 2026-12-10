-- One typed extension of the existing DomainWorkingStateProvider. Legacy rows retained.
CREATE TABLE IF NOT EXISTS domain_working_slots (
 domain TEXT NOT NULL, state_id TEXT NOT NULL, slot_kind TEXT NOT NULL CHECK(slot_kind IN ('COMMITTED','DRAFT','RECOVERY')),
 revision INTEGER NOT NULL CHECK(revision>0), payload_json TEXT NOT NULL, digest TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(domain,state_id,slot_kind)
);
CREATE TABLE IF NOT EXISTS domain_working_slot_versions (
 domain TEXT NOT NULL, state_id TEXT NOT NULL, slot_kind TEXT NOT NULL CHECK(slot_kind IN ('COMMITTED','DRAFT','RECOVERY')),
 revision INTEGER NOT NULL CHECK(revision>0), payload_json TEXT NOT NULL, digest TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(domain,state_id,slot_kind,revision)
);
CREATE TABLE IF NOT EXISTS domain_working_slot_operations (
 domain TEXT NOT NULL, state_id TEXT NOT NULL, slot_kind TEXT NOT NULL,
 operation_id TEXT NOT NULL, intent_digest TEXT NOT NULL, receipt_json TEXT NOT NULL,
 PRIMARY KEY(domain,state_id,slot_kind,operation_id)
);
CREATE TABLE IF NOT EXISTS domain_working_pending_intents (
 domain TEXT NOT NULL, state_id TEXT NOT NULL, slot_kind TEXT NOT NULL,
 operation_id TEXT NOT NULL, expected_revision INTEGER NOT NULL,
 match_digest TEXT NOT NULL, intent_digest TEXT NOT NULL, payload_json TEXT NOT NULL, working_base_json TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','OUTCOME_UNKNOWN','COMMITTED_CURRENT','COMMITTED_SUPERSEDED','KNOWN_NOT_COMMITTED','CONFLICT')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(domain,state_id,slot_kind,operation_id)
);
CREATE INDEX IF NOT EXISTS domain_working_pending_match ON domain_working_pending_intents(domain,state_id,slot_kind,match_digest,status);
CREATE TABLE IF NOT EXISTS domain_working_legacy_inventory (
 source_table TEXT NOT NULL, source_key TEXT NOT NULL, source_json TEXT NOT NULL, source_digest TEXT NOT NULL,
 target_domain TEXT NOT NULL, target_state_id TEXT NOT NULL, target_slot_kind TEXT NOT NULL,
 PRIMARY KEY(source_table,source_key)
);
