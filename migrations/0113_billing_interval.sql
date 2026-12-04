ALTER TABLE monitoring_checkout_sessions ADD COLUMN billing_interval TEXT NOT NULL DEFAULT 'month';
ALTER TABLE plan_checkout_sessions ADD COLUMN billing_interval TEXT NOT NULL DEFAULT 'month';
