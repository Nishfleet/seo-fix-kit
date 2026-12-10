-- Hours a part-day from a 24-hour export already holds, as a bitmask (bit n is hour n). NULL for whole days and spread days.
ALTER TABLE gsc_ai_history ADD COLUMN hours INTEGER;

-- Weekly, monthly and ranged totals from imports. Spread days in gsc_ai_history are worked out from these: each total
-- less the exact days, part-days and finer periods inside its range, spread evenly over its remaining days.
CREATE TABLE IF NOT EXISTS gsc_ai_periods (
  owner_email TEXT NOT NULL,
  target_host TEXT NOT NULL,
  source TEXT NOT NULL,
  period_from TEXT NOT NULL,
  period_to TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, target_host, source, period_from, period_to)
);
