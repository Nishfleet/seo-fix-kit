CREATE TABLE IF NOT EXISTS product_events (
  owner_email TEXT NOT NULL,
  event TEXT NOT NULL,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, event, day)
);

CREATE INDEX IF NOT EXISTS idx_product_events_day ON product_events (day, event);
