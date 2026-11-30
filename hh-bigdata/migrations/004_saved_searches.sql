CREATE TABLE saved_searches (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    search_text TEXT NOT NULL DEFAULT '',
    region TEXT NOT NULL DEFAULT '',
    date_from TEXT NOT NULL DEFAULT '',
    date_to TEXT NOT NULL DEFAULT '',
    experience TEXT NOT NULL DEFAULT '',
    employment TEXT NOT NULL DEFAULT '',
    schedule TEXT NOT NULL DEFAULT '',
    skill TEXT NOT NULL DEFAULT '',
    salary_min_rub INTEGER,
    salary_max_rub INTEGER,
    salary_only BOOLEAN NOT NULL DEFAULT FALSE,
    sort TEXT NOT NULL DEFAULT 'published_desc',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_saved_searches_user_created ON saved_searches (user_id, created_at DESC);
