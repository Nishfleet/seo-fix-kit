CREATE TABLE IF NOT EXISTS review_requests (
  id TEXT PRIMARY KEY,
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'sms')),
  token TEXT NOT NULL UNIQUE,
  target TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed', 'cancelled', 'opted_out')),
  reminded INTEGER NOT NULL DEFAULT 0,
  send_at TEXT NOT NULL,
  sent_at TEXT,
  remind_at TEXT,
  clicked_at TEXT,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS review_requests_due ON review_requests (status, send_at);
CREATE INDEX IF NOT EXISTS review_requests_site ON review_requests (owner_email, site, created_at);
CREATE INDEX IF NOT EXISTS review_requests_contact ON review_requests (owner_email, site, contact);

CREATE TABLE IF NOT EXISTS review_request_settings (
  owner_email TEXT NOT NULL,
  site TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  sms TEXT NOT NULL DEFAULT '',
  remind_days INTEGER NOT NULL DEFAULT 5,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, site)
);

CREATE TABLE IF NOT EXISTS review_request_optouts (
  owner_email TEXT NOT NULL,
  contact TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_email, contact)
);

CREATE TABLE IF NOT EXISTS sms_connections (
  owner_email TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'twilio',
  account_sid TEXT NOT NULL,
  auth_token_enc TEXT NOT NULL,
  from_number TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
