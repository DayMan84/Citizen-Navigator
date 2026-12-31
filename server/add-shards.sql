-- Run once on a database from before reports had a shard, and before the new service is deployed.
-- Reports from older copies of the app keep an empty shard, and only those copies still get them.
ALTER TABLE areas ADD COLUMN shard TEXT NOT NULL DEFAULT '';
