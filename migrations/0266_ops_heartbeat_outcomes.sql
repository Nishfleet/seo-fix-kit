-- What each scheduled job's last run did, so a job that swallows its own
-- per-item errors or is cut short by the lane's time budget stops reading ok:
-- state is ok, failed, degraded (items failed above the limit), cut_short or
-- running (lane rows while a run is in progress); processed and failed are
-- the item counts the job reported. Rows named lane:<lane> record each cron
-- lane: updated_at is its last start and last_ok_at its last finished run.
ALTER TABLE ops_heartbeats ADD COLUMN state TEXT NOT NULL DEFAULT '';
ALTER TABLE ops_heartbeats ADD COLUMN processed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ops_heartbeats ADD COLUMN failed INTEGER NOT NULL DEFAULT 0;

-- Seed one row per lane from the newest job heartbeat already on record, so
-- the external freshness check doesn't fail in the minutes between this
-- deploy and each lane's first run. A lane that doesn't run still goes stale.
INSERT OR IGNORE INTO ops_heartbeats (name, last_ok_at, updated_at, state)
  SELECT lane.column1, newest.at, newest.at, 'seeded'
  FROM (SELECT MAX(updated_at) AS at FROM ops_heartbeats WHERE name LIKE 'cron:%') AS newest,
    (VALUES ('lane:audits'), ('lane:monitoring'), ('lane:crawls'), ('lane:messaging'), ('lane:data')) AS lane
  WHERE newest.at IS NOT NULL;
