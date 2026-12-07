-- Optional site filter for each webhook: an empty list means every site.
ALTER TABLE api_webhooks ADD COLUMN sites_json TEXT;
