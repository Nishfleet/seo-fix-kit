# WordPress.org listing

The plugin lives in `shared/fix-apply/wordpress-plugin.js` and downloads from
`https://seofixkit.com/downloads/seo-fix-kit-connector.zip`. A test checks the readme
and header rules WordPress.org enforces.

To submit:

1. Sign in at wordpress.org, then set `Contributors:` in the readme to that
   WordPress.org username (it is case sensitive), with a new version (see below), and
   publish it.
2. Build the WordPress.org zip with `npm run wordpress:zip -- --wordpress-org`
   (it lands in `dist-wordpress/`) and upload it at
   https://wordpress.org/plugins/developers/add/. The slug comes from the plugin
   name: `seo-fix-kit-connector`. This builds the current source, published or not. Don't upload the zip from the download link above:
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

From 1.14.0 that JSON also carries `sha256`, the hash of the zip that `/downloads/` serves.
The zip is built with a fixed timestamp on every entry (`wordpressPluginZip()`), so the same
plugin files always give the same bytes and the same hash. `/downloads/` serves the published
copy, not the current source (see "Publishing"). The plugin hooks
`upgrader_pre_download`, reads the JSON again, downloads the zip itself and installs it only
if its sha256 matches; otherwise WordPress shows the error and keeps the installed version.
Sites on 1.13.0 or older don't check, so the check applies from the update after 1.14.0.

Every change to the plugin's PHP, readme or `uninstall.php` needs a new
`WORDPRESS_PLUGIN_VERSION`, a changelog entry and the new version and zip hash in
`shared/fix-apply/wordpress-plugin.manifest.json` (`npm run wordpress:zip` prints the hash).
`test/wordpress-plugin-version-follows-code.test.mjs` fails until all three are done, because
installed sites are only offered code under a higher version number.

## Publishing

Merging and deploying never change which plugin customers are offered. `/downloads/` serves
`shared/fix-apply/wordpress-release.js` (the published zip, its version and hash), and the
report's "update available" notice compares against that version. To publish:

1. Merge the plugin change (new version, changelog and manifest, as above).
2. On an up-to-date branch from `main`, run `npm run wordpress:publish`. It builds the plugin
   from the committed files at `HEAD` and rewrites `wordpress-release.js`.
3. Commit that file on its own and merge it. Sites are offered the version once it deploys.

### Rolling back the published version

Run `npm run wordpress:publish -- <git-ref>` with a commit that holds the version you want,
then commit and merge the file as above. It needs that commit in the local clone. For 1.14.0:

    npm run wordpress:publish -- 'c8380d24^'

Sites that already updated do not downgrade by themselves: WordPress only offers a higher
version number. A rollback changes what new downloads and not-yet-updated sites get. To move
updated sites off a bad version, publish a fix under a higher version number, or have the
site owner replace the plugin by hand with the older zip.

WordPress.org doesn't allow plugins that update themselves from elsewhere, so the
`--wordpress-org` build leaves out the `Update URI` header line, the two update
filters and their handlers (`wordpressPluginPhp({ wordpressOrg: true })`). Installs from
the seofixkit.com zip keep updating from seofixkit.com.

Sites on 1.12 or older can't update themselves, so the report's CMS panel shows the
installed version with an update link. On 1.11 or older, when pages show The SEO Framework,
Slim SEO, Squirrly or SmartCrawl in the head, the app keeps description, canonical, social
tags and robots as hand edits that ask for the update.
