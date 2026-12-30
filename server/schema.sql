CREATE TABLE IF NOT EXISTS areas (
  id TEXT PRIMARY KEY, reporter TEXT NOT NULL, kind TEXT NOT NULL, system TEXT NOT NULL, body TEXT,
  x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, killer TEXT,
  typed INTEGER NOT NULL DEFAULT 0, at INTEGER NOT NULL, last_at INTEGER NOT NULL,
  shard TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS areas_reporter ON areas (reporter, at);
-- Players who found an area quiet since it was last confirmed.
CREATE TABLE IF NOT EXISTS quiet (area TEXT NOT NULL, reporter TEXT NOT NULL, PRIMARY KEY (area, reporter));
-- One player counts once a day against another on each shard, however often they are killed.
-- `typed` is 1 for a name the player typed, and 0 for one from the game log.
CREATE TABLE IF NOT EXISTS kills (
  handle TEXT NOT NULL COLLATE NOCASE, reporter TEXT NOT NULL, day INTEGER NOT NULL, area TEXT NOT NULL, at INTEGER NOT NULL, typed INTEGER NOT NULL DEFAULT 0,
  shard TEXT NOT NULL DEFAULT '', PRIMARY KEY (handle, reporter, day, shard)
);
-- Players' ore finds. One player counts once in a cell, for each ore and game version.
CREATE TABLE IF NOT EXISTS ore_finds (
  reporter TEXT NOT NULL, system TEXT NOT NULL, body TEXT NOT NULL, ore TEXT NOT NULL, patch TEXT NOT NULL, cell TEXT NOT NULL,
  id TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL, turns INTEGER NOT NULL, at INTEGER NOT NULL, saved INTEGER NOT NULL,
  PRIMARY KEY (reporter, system, body, ore, patch, cell)
);
CREATE INDEX IF NOT EXISTS ore_finds_saved ON ore_finds (saved);
-- The finished list, so that a request reads one row and not every find.
CREATE TABLE IF NOT EXISTS ore_map (id INTEGER PRIMARY KEY, built INTEGER NOT NULL, changed INTEGER NOT NULL, cells TEXT NOT NULL, unplaced TEXT NOT NULL);
-- Locations players sent in. Only those with the state 'live' are given to other players.
CREATE TABLE IF NOT EXISTS places (
  id TEXT PRIMARY KEY, reporter TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, note TEXT NOT NULL,
  system TEXT NOT NULL, body TEXT, frame TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, z REAL NOT NULL,
  source TEXT NOT NULL, at INTEGER NOT NULL, state TEXT NOT NULL, saved INTEGER NOT NULL, decided INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS places_state ON places (state, decided);
CREATE INDEX IF NOT EXISTS places_reporter ON places (reporter, saved);
-- Layers of painted maps that players sent in. A layer never changes. `size` is the length of `data`.
CREATE TABLE IF NOT EXISTS maps (
  n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, reporter TEXT NOT NULL, system TEXT NOT NULL, body TEXT NOT NULL,
  note TEXT NOT NULL, items INTEGER NOT NULL, size INTEGER NOT NULL, data TEXT NOT NULL, state TEXT NOT NULL, saved INTEGER NOT NULL, decided INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS maps_state ON maps (state, saved);
CREATE INDEX IF NOT EXISTS maps_reporter ON maps (reporter, saved);
CREATE INDEX IF NOT EXISTS maps_size ON maps (size);
-- Each version of a world's shared map: the layers in the order they are drawn. The one with `live` = 1 is what players see.
CREATE TABLE IF NOT EXISTS map_versions (
  system TEXT NOT NULL, body TEXT NOT NULL, n INTEGER NOT NULL, at INTEGER NOT NULL, why TEXT NOT NULL, about INTEGER NOT NULL, layers TEXT NOT NULL, live INTEGER NOT NULL,
  PRIMARY KEY (system, body, n)
);
CREATE UNIQUE INDEX IF NOT EXISTS map_versions_live ON map_versions (system, body) WHERE live = 1;
-- Landing approaches players sent in. `data` never holds anything from telemetry. `votes` is counted from the table below.
CREATE TABLE IF NOT EXISTS approaches (
  id TEXT PRIMARY KEY, reporter TEXT NOT NULL, system TEXT NOT NULL, data TEXT NOT NULL, votes TEXT NOT NULL,
  state TEXT NOT NULL, saved INTEGER NOT NULL, decided INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS approaches_state ON approaches (state, system, decided);
CREATE INDEX IF NOT EXISTS approaches_reporter ON approaches (reporter, saved);
-- One vote for each copy of the app, approach and ship size. Voting again replaces it.
CREATE TABLE IF NOT EXISTS approach_votes (
  approach TEXT NOT NULL, reporter TEXT NOT NULL, size TEXT NOT NULL, good INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (approach, reporter, size)
);
CREATE INDEX IF NOT EXISTS approach_votes_reporter ON approach_votes (reporter, at);
-- Requests for escorts and gunners. `handle` is NULL unless its player chose to share it, and again once the mission is closed.
CREATE TABLE IF NOT EXISTS missions (
  id TEXT PRIMARY KEY, owner TEXT NOT NULL, shard TEXT NOT NULL, system TEXT NOT NULL, escort INTEGER NOT NULL, gunner INTEGER NOT NULL,
  minutes INTEGER NOT NULL, pay INTEGER NOT NULL, note TEXT NOT NULL, handle TEXT, state TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS missions_shard ON missions (shard, state, at);
CREATE INDEX IF NOT EXISTS missions_owner ON missions (owner);
CREATE TABLE IF NOT EXISTS mission_crew (
  mission TEXT NOT NULL, reporter TEXT NOT NULL, role TEXT NOT NULL, handle TEXT, share TEXT, answered INTEGER NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (mission, reporter)
);
CREATE INDEX IF NOT EXISTS mission_crew_reporter ON mission_crew (reporter);
-- How many missions a copy of the app posted today.
CREATE TABLE IF NOT EXISTS mission_posts (reporter TEXT NOT NULL, day INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (reporter, day));
-- What a player said about a mission giver. Only ever given back to the player who said it.
CREATE TABLE IF NOT EXISTS mission_ratings (
  owner TEXT NOT NULL, reporter TEXT NOT NULL, stars INTEGER NOT NULL, paid INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (reporter, owner)
);
