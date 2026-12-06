UPDATE site_claims
SET status = 'pending', verified_at = NULL, verification_method = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE status = 'verified'
  AND verification_method IN (
    'cms-contentful', 'cms-sanity', 'cms-strapi', 'cms-storyblok', 'cms-payload', 'cms-datocms'
  );
