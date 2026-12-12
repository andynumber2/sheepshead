-- When a replaced player takes their seat back, idle time on their turn restarts from here.
ALTER TABLE game_players ADD COLUMN turn_reset_at TEXT;
