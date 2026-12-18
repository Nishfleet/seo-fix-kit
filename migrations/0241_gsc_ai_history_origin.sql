-- Where a stored generative AI day came from: NULL for a Search Console or Bing export import, 'api' for a day pulled
-- from the Search Console API's generative AI scope. API days win over imported ones and an import never overwrites
-- them; clearing imports leaves them in place.
ALTER TABLE gsc_ai_history ADD COLUMN origin TEXT;
