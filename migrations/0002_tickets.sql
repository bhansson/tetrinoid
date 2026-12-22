CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  seed INTEGER NOT NULL,
  player TEXT,
  issued_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX tickets_by_age ON tickets (issued_at);
