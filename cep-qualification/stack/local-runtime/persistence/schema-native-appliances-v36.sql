CREATE TABLE native_appliance_profiles (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  revision TEXT NOT NULL,
  engine TEXT NOT NULL CHECK (engine IN ('qemu','dynamips','vpcs','docker','iou')),
  specification_json TEXT NOT NULL CHECK (json_valid(specification_json)),
  UNIQUE (source_key, revision)
) STRICT;

CREATE TABLE native_appliance_assets (
  id TEXT PRIMARY KEY,
  format TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK (byte_length >= 0),
  virtual_length INTEGER NOT NULL CHECK (virtual_length >= 0),
  root_id TEXT,
  locator TEXT NOT NULL,
  source_json TEXT NOT NULL CHECK (json_valid(source_json))
) STRICT;

CREATE TABLE native_appliance_profile_assets (
  profile_id TEXT NOT NULL REFERENCES native_appliance_profiles(id),
  slot INTEGER NOT NULL CHECK (slot >= 0),
  asset_id TEXT NOT NULL REFERENCES native_appliance_assets(id),
  PRIMARY KEY (profile_id, slot)
) STRICT;

CREATE TABLE native_appliance_instances (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES native_appliance_profiles(id),
  definition_id TEXT NOT NULL,
  definition_revision TEXT NOT NULL,
  node_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  binding_json TEXT NOT NULL CHECK (json_valid(binding_json)),
  name TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL CHECK (state IN ('STOPPED','STARTING','RUNNING','PAUSED','STOPPING','UNRECONCILED')),
  runtime_json TEXT CHECK (runtime_json IS NULL OR json_valid(runtime_json)),
  UNIQUE (run_id, node_id),
  UNIQUE (id, run_id)
) STRICT;

CREATE TABLE native_appliance_links (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('cable','switch','hub')),
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE (id, run_id)
) STRICT;

CREATE TABLE native_appliance_link_ports (
  instance_id TEXT NOT NULL,
  port_id TEXT NOT NULL,
  link_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  vlan_mode TEXT NOT NULL CHECK (vlan_mode IN ('transparent','access','trunk')),
  vlan INTEGER CHECK (vlan IS NULL OR vlan BETWEEN 1 AND 4094),
  PRIMARY KEY (instance_id, port_id),
  FOREIGN KEY (instance_id, run_id) REFERENCES native_appliance_instances(id, run_id),
  FOREIGN KEY (link_id, run_id) REFERENCES native_appliance_links(id, run_id) ON DELETE CASCADE
) STRICT;

CREATE INDEX native_appliance_link_members ON native_appliance_link_ports(link_id);

CREATE TABLE native_appliance_operations (
  id TEXT PRIMARY KEY,
  request_digest TEXT NOT NULL,
  kind TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PENDING','COMMITTED','FAILED','UNCERTAIN')),
  result_json TEXT CHECK (result_json IS NULL OR json_valid(result_json)),
  changed_at TEXT NOT NULL
) STRICT;
