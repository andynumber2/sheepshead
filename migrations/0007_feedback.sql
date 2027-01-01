-- Feedback sent from the table (#275).
-- game_id, hand_number, and seq name the last action the sender had seen. They are
-- not foreign keys, so feedback outlives its game. AUTOINCREMENT never reuses an id,
-- so a reader only has to remember the last id it read.
CREATE TABLE feedback (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  game_id     INTEGER NOT NULL,
  hand_number INTEGER NOT NULL,
  seq         INTEGER,
  message     TEXT    NOT NULL,
  screen      TEXT,
  browser     TEXT,
  build       TEXT,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- The daily limits count only today's rows.
CREATE INDEX idx_feedback_created ON feedback(created_at);
CREATE INDEX idx_feedback_user ON feedback(user_id, created_at);
