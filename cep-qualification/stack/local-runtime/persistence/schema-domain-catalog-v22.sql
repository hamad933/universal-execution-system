-- Derived navigation only. Exact bodies and hashes remain in domain slots.
CREATE TABLE IF NOT EXISTS domain_working_catalog (
 domain TEXT NOT NULL, state_id TEXT NOT NULL, slot_kind TEXT NOT NULL,
 revision INTEGER NOT NULL, digest TEXT NOT NULL, object_id TEXT, title TEXT,
 PRIMARY KEY(domain,state_id,slot_kind),
 FOREIGN KEY(domain,state_id,slot_kind) REFERENCES domain_working_slots(domain,state_id,slot_kind) ON DELETE CASCADE
);
INSERT OR IGNORE INTO domain_working_catalog(domain,state_id,slot_kind,revision,digest,object_id,title)
SELECT domain,state_id,slot_kind,revision,digest,
 CASE WHEN domain='enterprise' THEN json_extract(payload_json,'$.enterpriseId') ELSE json_extract(payload_json,'$.definition.id') END,
 CASE WHEN domain='enterprise' THEN json_extract(payload_json,'$.enterpriseId') ELSE json_extract(payload_json,'$.definition.title') END
FROM domain_working_slots WHERE domain IN ('enterprise','labs','scenarios') AND slot_kind='COMMITTED';
