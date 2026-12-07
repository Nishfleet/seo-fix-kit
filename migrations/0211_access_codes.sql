-- A 6-digit sign-in code sent beside the email link, for devices where the link opens the wrong app.
ALTER TABLE access_tokens ADD COLUMN code_hash TEXT;
ALTER TABLE access_tokens ADD COLUMN code_attempts INTEGER NOT NULL DEFAULT 0;
