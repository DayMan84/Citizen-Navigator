-- Run once on a database from before reports had a shard, and before the new service is deployed.
-- Reports from older copies of the app keep an empty shard, and only those copies still get them.
ALTER TABLE areas ADD COLUMN shard TEXT NOT NULL DEFAULT '';
CREATE TABLE kills_by_shard (
  handle TEXT NOT NULL COLLATE NOCASE, reporter TEXT NOT NULL, day INTEGER NOT NULL, area TEXT NOT NULL, at INTEGER NOT NULL, typed INTEGER NOT NULL DEFAULT 0,
  shard TEXT NOT NULL DEFAULT '', PRIMARY KEY (handle, reporter, day, shard)
);
INSERT INTO kills_by_shard (handle, reporter, day, area, at, typed) SELECT handle, reporter, day, area, at, typed FROM kills;
DROP TABLE kills;
ALTER TABLE kills_by_shard RENAME TO kills;
