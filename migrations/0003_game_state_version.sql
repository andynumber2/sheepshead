-- Optimistic concurrency guard for game_state (#215).
-- Every write to a game's state increments version and only succeeds if the
-- version it read is still current. Existing rows start at 0.

ALTER TABLE game_state ADD COLUMN version INTEGER NOT NULL DEFAULT 0;
