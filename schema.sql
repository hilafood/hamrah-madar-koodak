PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS payment_requests (
  id TEXT PRIMARY KEY,
  payer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  tracking_number TEXT NOT NULL,
  items_json TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  access_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS entitlements (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES payment_requests(id) ON DELETE CASCADE,
  entitlement_id TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_requests_status_created
  ON payment_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_entitlements_request_expiry
  ON entitlements(request_id, expires_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_entitlements_request_grant ON entitlements(request_id, entitlement_id);
