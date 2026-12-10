-- The language picked in the app's Language menu or at sign-in. It sets the owner's email language but never the
-- clients' default, which stays the language saved in Billing, Language and region.
ALTER TABLE workspace_settings ADD COLUMN app_language TEXT;
