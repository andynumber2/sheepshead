-- A poll reads only today's scores and this game's scores, so both lookups need the date.
CREATE INDEX idx_score_events_user_date ON score_events(user_id, recorded_at);
CREATE INDEX idx_score_events_game_date ON score_events(game_id, recorded_at);
DROP INDEX idx_score_events_user;
DROP INDEX idx_score_events_game;
