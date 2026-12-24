-- Autopilot "ask first": a run stages its fixes as an awaiting_approval run and changes nothing until the owner
-- approves them. New sites start with it on (the PUT route sets 1 for a new row); sites already on keep 0, so
-- nothing changes for them.
ALTER TABLE autopilot_sites ADD COLUMN ask_first INTEGER NOT NULL DEFAULT 0;
