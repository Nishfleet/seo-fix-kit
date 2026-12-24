-- Marketing emails (checkout reminders, upsell, win-back, nudges, the launch
-- announcement, roadmap news, weekly tasks, feedback asks) get their own
-- switch, so a one-click List-Unsubscribe on one of them no longer also
-- turns off the service alerts (site down, expiry, traffic drop, connection
-- broken) and audit results that `audit_emails` keeps gating.
--
-- Owners who unsubscribed under the old single switch stay off both: we
-- can't tell whether they meant marketing only, so the conservative reading
-- is that they asked for no optional email at all. They can turn either
-- switch back on from Settings, Notifications.
ALTER TABLE email_preferences ADD COLUMN marketing_emails TEXT NOT NULL DEFAULT 'on';

UPDATE email_preferences SET marketing_emails = 'off' WHERE audit_emails = 'off';
