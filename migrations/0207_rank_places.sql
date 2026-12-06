ALTER TABLE rank_device_sites ADD COLUMN place_code INTEGER;
ALTER TABLE rank_device_sites ADD COLUMN place_name TEXT NOT NULL DEFAULT '';
ALTER TABLE rank_device_sites ADD COLUMN place_source TEXT NOT NULL DEFAULT '';
