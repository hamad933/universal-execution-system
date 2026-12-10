CREATE TABLE IF NOT EXISTS cep_workspace_owner (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), identity TEXT NOT NULL UNIQUE,
 proof_ref TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cep_evidence_criteria (
 ref TEXT PRIMARY KEY, payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS cep_admitted_evidence (
 ref TEXT PRIMARY KEY, evidence_id TEXT NOT NULL, revision_id TEXT NOT NULL,
 payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL,
 UNIQUE(evidence_id, revision_id)
);
CREATE TABLE IF NOT EXISTS cep_evidence_lifecycle (
 ref TEXT PRIMARY KEY REFERENCES cep_admitted_evidence(ref),
 state TEXT NOT NULL CHECK(state IN ('ADMITTED','WITHDRAWN'))
);
CREATE TABLE IF NOT EXISTS cep_relation_events (
 relation_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
 operation_id TEXT NOT NULL UNIQUE, intent_digest TEXT NOT NULL,
 payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL,
 PRIMARY KEY(relation_id,revision)
);
