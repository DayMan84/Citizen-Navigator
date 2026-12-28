CREATE TABLE IF NOT EXISTS areas (
  id TEXT PRIMARY KEY, reporter TEXT NOT NULL, kind TEXT NOT NULL, system TEXT NOT NULL, body TEXT,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, killer TEXT, at INTEGER NOT NULL, last_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS areas_reporter ON areas (reporter, at);
-- Players who found an area quiet since it was last confirmed.
CREATE TABLE IF NOT EXISTS quiet (area TEXT NOT NULL, reporter TEXT NOT NULL, PRIMARY KEY (area, reporter));
-- One player counts once a day against another, however often they are killed.
CREATE TABLE IF NOT EXISTS kills (
  handle TEXT NOT NULL, reporter TEXT NOT NULL, day INTEGER NOT NULL, area TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (handle, reporter, day)
);
