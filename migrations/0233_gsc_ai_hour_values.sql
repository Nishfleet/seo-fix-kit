-- Each hour a part-day holds, as JSON {"hour": [impressions, clicks]}, so a later 24-hour export can replace an hour
-- with fresher numbers instead of skipping it. NULL for whole days, spread days and part-days saved before this column.
ALTER TABLE gsc_ai_history ADD COLUMN hour_values TEXT;
