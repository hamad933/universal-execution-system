-- AAR save operation receipts remain durable across lost acknowledgements and restarts.
-- This is a separate mutable analysis journal; sealed facts are never updated.
CREATE TABLE IF NOT EXISTS result_aar_operations (
  result_id TEXT NOT NULL,
  revision_id TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  intent_digest TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (result_id, revision_id, operation_id),
  FOREIGN KEY (result_id, revision_id) REFERENCES sealed_results(result_id, revision_id)
);
