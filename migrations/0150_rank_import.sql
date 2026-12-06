-- Rank history brought in from another tool's CSV export is marked so it is never mistaken for our own checks.
ALTER TABLE serp_snapshots ADD COLUMN source TEXT;
