CREATE TABLE IF NOT EXISTS note_projection_reconciliation(document_id TEXT PRIMARY KEY,status TEXT NOT NULL,error TEXT,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS domain_working_operations(domain TEXT NOT NULL,state_id TEXT NOT NULL,operation_id TEXT NOT NULL,intent_digest TEXT NOT NULL,receipt_json TEXT NOT NULL,PRIMARY KEY(domain,state_id,operation_id));
