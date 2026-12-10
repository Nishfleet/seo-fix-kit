-- 1 when a day's numbers were spread from a weekly, monthly or ranged total, or come from part of a day in a 24-hour export. Exact daily numbers are 0, and an estimate never replaces them.
ALTER TABLE gsc_ai_history ADD COLUMN estimated INTEGER NOT NULL DEFAULT 0;
