PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS incidents (
  id TEXT PRIMARY KEY,
  source_key TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_timestamp TEXT,
  location TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Fire',
  current_status TEXT NOT NULL,
  classification TEXT NOT NULL CHECK (classification IN ('pending', 'active', 'closed', 'unverified')),
  original_text TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  closed_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_incidents_classification_last_seen
  ON incidents(classification, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_location
  ON incidents(location);

CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL,
  source_key TEXT NOT NULL,
  source_timestamp TEXT,
  status TEXT NOT NULL,
  classification TEXT NOT NULL,
  raw_text TEXT NOT NULL,
  source_url TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  fingerprint TEXT NOT NULL UNIQUE,
  FOREIGN KEY (incident_id) REFERENCES incidents(id)
);

CREATE INDEX IF NOT EXISTS idx_observations_incident_time
  ON observations(incident_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS system_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO system_state(key, value, updated_at)
VALUES ('source_status', 'never_checked', datetime('now'));
CREATE INDEX IF NOT EXISTS idx_incidents_key ON incidents(source_key,last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_incidents_seen ON incidents(last_seen_at DESC);

-- 0.4.0: which incidents each source row listed (used to group parent alerts). Additive only.
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  source_timestamp TEXT,
  raw_text TEXT NOT NULL,
  unreadable INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_items (
  alert_id TEXT NOT NULL,
  position INTEGER NOT NULL,
  incident_id TEXT NOT NULL,
  location TEXT NOT NULL,
  status TEXT NOT NULL,
  PRIMARY KEY (alert_id, position),
  FOREIGN KEY (alert_id) REFERENCES alerts(id),
  FOREIGN KEY (incident_id) REFERENCES incidents(id)
);
CREATE INDEX IF NOT EXISTS idx_alert_items_incident ON alert_items(incident_id);
