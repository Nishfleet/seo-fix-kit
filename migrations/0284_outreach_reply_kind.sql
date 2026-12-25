-- What a prospect's reply to link outreach said, sorted into one of five kinds, and the start of the reply.
ALTER TABLE outreach_prospects ADD COLUMN reply_kind TEXT NOT NULL DEFAULT '';
ALTER TABLE outreach_prospects ADD COLUMN reply_snippet TEXT NOT NULL DEFAULT '';
