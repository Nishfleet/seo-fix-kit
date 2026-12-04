# WordPress.org listing

The plugin lives in `shared/fix-apply/wordpress-plugin.js` and downloads from
`https://seofixkit.com/downloads/seo-fix-kit-connector.zip`. A test checks the readme
and header rules WordPress.org enforces.

To submit:

1. Sign in at wordpress.org, then set `Contributors:` in the readme to that
   WordPress.org username (it is case sensitive) and redeploy.
2. Download the zip above and upload it at
   https://wordpress.org/plugins/developers/add/. The slug comes from the plugin
   name: `seo-fix-kit-connector`.
3. Answer the review email. Review usually takes 1 to 4 weeks.
4. Once approved, commit `seo-fix-kit-connector/` to the plugin's SVN `trunk`, copy
   it to `tags/<version>`, and keep `Stable tag` equal to `WORDPRESS_PLUGIN_VERSION`.

Bump `Tested up to` when a new major WordPress version ships. 7.2 is due on
8 December 2026.
