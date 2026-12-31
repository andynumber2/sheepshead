CREATE INDEX idx_score_events_game_user ON score_events(game_id, user_id);
CREATE INDEX idx_score_events_user_date ON score_events(user_id, recorded_at);
