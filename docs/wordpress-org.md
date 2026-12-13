# WordPress.org listing

The plugin lives in `shared/fix-apply/wordpress-plugin.js` and downloads from
`https://seofixkit.com/downloads/seo-fix-kit-connector.zip`. A test checks the readme
and header rules WordPress.org enforces.

To submit:

1. Sign in at wordpress.org, then set `Contributors:` in the readme to that
   WordPress.org username (it is case sensitive) and redeploy.
2. Build the WordPress.org zip with `npm run wordpress:zip -- --wordpress-org`
   (it lands in `dist-wordpress/`) and upload it at
   https://wordpress.org/plugins/developers/add/. The slug comes from the plugin
   name: `seo-fix-kit-connector`. Don't upload the zip from the download link above:
   it carries the self-updater that WordPress.org rejects.
3. Answer the review email. Review usually takes 1 to 4 weeks.
4. Once approved, commit `seo-fix-kit-connector/` to the plugin's SVN `trunk`, copy
   it to `tags/<version>`, and keep `Stable tag` equal to `WORDPRESS_PLUGIN_VERSION`.

Bump `Tested up to` when a new major WordPress version ships. It is 7.2, released on
8 December 2026 (https://wordpress.org/download/releases/).

## Updates before the listing exists

From 1.13.0 the zip carries `Update URI: https://seofixkit.com/` and answers WordPress's
`update_plugins_seofixkit.com` filter (and `pre_set_site_transient_update_plugins` on
WordPress before 5.8). It reads `https://seofixkit.com/downloads/seo-fix-kit-connector.json`
twice a day and offers one-click updates on the Plugins screen. It only accepts a package
URL on seofixkit.com.

WordPress.org doesn't allow plugins that update themselves from elsewhere, so the
`--wordpress-org` build leaves out the `Update URI` header line, the two update
filters and their handlers (`wordpressPluginPhp({ wordpressOrg: true })`). Installs from
the seofixkit.com zip keep updating from seofixkit.com.

Sites on 1.12 or older can't update themselves, so the report's CMS panel shows the
installed version with an update link. On 1.11 or older, when pages show The SEO Framework,
Slim SEO, Squirrly or SmartCrawl in the head, the app keeps description, canonical, social
tags and robots as hand edits that ask for the update.
