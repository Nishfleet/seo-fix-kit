-- How a webhook picks its events: 'default' follows the current chat defaults (new chat alerts reach it), 'all'
-- gets every event, 'chosen' gets only events_json. NULL marks rows made before this column; the worker reads
-- those from events_json (see webhookEventsMode in worker/lib/webhooks.js).
ALTER TABLE api_webhooks ADD COLUMN events_mode TEXT;
