CREATE TABLE IF NOT EXISTS structured_assets (
  asset_id TEXT PRIMARY KEY,
  mime TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK (byte_length > 0),
  width INTEGER NOT NULL CHECK (width > 0),
  height INTEGER NOT NULL CHECK (height > 0),
  received INTEGER NOT NULL DEFAULT 0 CHECK (received BETWEEN 0 AND byte_length),
  ready INTEGER NOT NULL DEFAULT 0 CHECK (ready IN (0,1)),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS structured_asset_parts (
  asset_id TEXT NOT NULL REFERENCES structured_assets(asset_id),
  byte_offset INTEGER NOT NULL CHECK (byte_offset >= 0),
  contents BLOB NOT NULL CHECK (length(contents) > 0),
  PRIMARY KEY (asset_id, byte_offset)
) WITHOUT ROWID;

