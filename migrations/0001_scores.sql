CREATE TABLE scores (
  player TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  chain INTEGER NOT NULL,
  level INTEGER NOT NULL,
  seed INTEGER NOT NULL UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX scores_by_score ON scores (score DESC, created_at);
