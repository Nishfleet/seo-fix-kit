-- Rank alerts beyond drops: gains, entering or leaving the top 3 / top 10,
-- and the ranking page switching. On by default for every site.
ALTER TABLE rank_alert_rules ADD COLUMN notify_gains INTEGER NOT NULL DEFAULT 1;
ALTER TABLE rank_alert_rules ADD COLUMN bands TEXT NOT NULL DEFAULT '3,10';
ALTER TABLE rank_alert_rules ADD COLUMN notify_pages INTEGER NOT NULL DEFAULT 1;
