CREATE TABLE saved_searches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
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
    salary_only INTEGER NOT NULL DEFAULT 0,
    sort TEXT NOT NULL DEFAULT 'published_desc',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);
CREATE INDEX ix_saved_searches_user_created ON saved_searches (user_id, created_at DESC);
