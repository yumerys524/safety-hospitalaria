-- Password reset tokens: short-lived, single-use tokens sent by email.
-- token is the raw value we email the user (never stored elsewhere); we
-- only ever look it up by exact match, so no hashing needed here (it's
-- high-entropy and single-use, unlike a login password).
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  token TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_token ON password_reset_tokens(token);
