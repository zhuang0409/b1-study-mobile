-- D1 stores only the revision pointer. The full, growing learner archive lives in R2.
CREATE TABLE IF NOT EXISTS learner_state (
  owner TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  state_key TEXT,
  updated_at TEXT NOT NULL
);
