CREATE TABLE IF NOT EXISTS cep_formal_review_events (
      review_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0),
      operation_id TEXT NOT NULL UNIQUE, intent_digest TEXT NOT NULL,
      payload_json TEXT NOT NULL, payload_digest TEXT NOT NULL,
      committed_at TEXT NOT NULL, PRIMARY KEY(review_id,revision)
    );
    CREATE TABLE IF NOT EXISTS cep_formal_review_authorities (
      identity TEXT PRIMARY KEY, permission_proof_ref TEXT NOT NULL,
      can_assign INTEGER NOT NULL CHECK(can_assign IN (0,1)),
      active INTEGER NOT NULL CHECK(active IN (0,1))
    );
