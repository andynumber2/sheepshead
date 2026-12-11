-- Game endings and leaving (#137).
-- stand_in is NULL, 'left', or 'replaced'. last_seen_at has no default because
-- SQLite cannot add a column with a datetime('now') default; human seat inserts set it.
ALTER TABLE game_players ADD COLUMN leave_after_hand INTEGER NOT NULL DEFAULT 0;
ALTER TABLE game_players ADD COLUMN stand_in TEXT;
ALTER TABLE game_players ADD COLUMN last_seen_at TEXT;
ALTER TABLE games ADD COLUMN admin_user_id INTEGER REFERENCES users(id);
UPDATE games SET admin_user_id = created_by;
