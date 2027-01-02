# Fixes in the customer's CMS

Paid reports can push fixes straight into WordPress, Shopify and Webflow (`shared/fix-apply/`), or ship them at the
edge (Cloudflare Worker or a script tag) when there is no CMS access. Every apply previews first, keeps a snapshot,
checks the live page afterwards, re-audits, and can be undone.

## Undo order

Each change keeps only its own before and after, so a change can't be undone while a newer one that is still in place
set the same field on the same page. Single Undo (409 `CMS_UNDO_NEWER_FIRST`, also on the `?check=1` preflight),
"Revert all" and Autopilot's own undo write nothing for it and say to undo the newer change first. Changes to other
fields undo in any order. A newer change stops counting once it is undone, or once its undo left the field because the
customer had edited it (`shared/fix-apply/undo-order.js`).
"Try undo again" only touches what the earlier try didn't put back.

## Edits made while we write

Where the platform can refuse a stale write, the adapter uses that, so an edit made between our read and our write is
kept. These have the check:

- Shopify SEO title, meta description, JSON-LD and noindex: `metafieldsSet` with `compareDigest`.
- Shopify redirects on a path that had none: `urlRedirectCreate` refuses a path that has one by then.
- GitHub and GitLab fix requests: a new branch from the commit that was read. The default branch is never written, and
  the platform's merge shows any later change.

These have no version check, so an edit made in the moment between our read and our write is overwritten:

- Shopify: removing a metafield (undo of a field that was empty before, or lifting noindex), product image alt text,
  translations (`translationsRegister` checks only the main-language source, `translationsRemove` nothing), changing or
  removing an existing redirect, the IndexNow key redirect, and `robots.txt.liquid`.
- WordPress (core REST API and our plugin): SEO fields, image alt text, redirects, site settings, and internal links,
  which save the whole post body.
- BigCommerce: product, category and web page title and description.
- Magento: product, category and CMS page meta title and description.

## AI-written fixes

`shared/ai-page-fixes.js` (prompts, limits, validation) and `worker/lib/ai-page-fixes.js` (model calls) write:

| Fix | Applied where | Limit |
| --- | --- | --- |
| Title | every CMS and the edge | 580px in Google's 20px Arial, at least 25 characters |
| Meta description | every CMS and the edge | 70-160 characters and 920px at 14px |
| Image alt text (vision) | WordPress (page content, else media library), Shopify product images, the edge | 125 characters; decorative images get `alt=""` |
| WebPage `about`/`mentions` + Person author | every CMS and the edge, merged into one `@graph` with other JSON-LD fixes | only for pages with no page-level schema |
| Answer-first opening | copied by the owner after approval | 80 words, facts from the page only |

- Drafts live in `ai_fix_drafts`. Nothing reaches a site until the owner approves a draft; approved drafts join the
  normal CMS preview, apply, verify and undo flow (op keys `title`, `description`, `jsonLd`, `alt:<image URL>`).
- Model calls only run for paying owners (Fix Pack for the report, plus a paid plan key) and are charged to the plan's
  monthly AI and data allowance and the global daily ceiling (`worker/lib/spend-budget.js`). One call covers 8 pages or
  8 images; one run covers at most 40 of each.
- Needs `AI_VISIBILITY_ANTHROPIC_API_KEY` (shared with ad copy and AI visibility). Without it the panel says the feature
  is switching on soon.
- Alt text on WordPress needs the Connector plugin version that ships with this change (it answers `alts` on `GET /fields`). Shopify alt text needs the `read_files` and
  `write_files` scopes, so stores connected before this change reconnect once. Webflow alt text goes through the edge.
- Translated pages: a page under a language folder (`/fr/products/...`, `/en-ca/pages/...`, `/fr/product-page/...`) or
  with a Wix `?lang=fr` parameter is never written to the main-language fields, because Shopify, Wix, Contentful,
  Strapi, Payload, DatoCMS, Sanity and Magento keep translated SEO apart from the main entry. On the headless CMSs and
  Magento the fix is a hand edit naming where that locale is edited; a folder for the CMS's own default language
  (`/en/` on an `en-US` Contentful space) is still written.
  On a Webflow Localization site, a static page under a secondary locale's subdirectory (`/fr/about`) is matched to the
  primary page and its SEO and Open Graph title and description are written to that locale (`/pages/{id}?localeId=`);
  undo restores the locale's own values. Localized CMS item pages and schema on locale pages are hand edits pointing to
  the Designer's Localization view.
  With `SHOPIFY_TRANSLATION_WRITES=true` and a store that approved `read_translations` and `write_translations`, the SEO
  title and description of a Shopify product, collection, page or article under a plain language folder (`/fr/`) are
  written as that language's translation (`translationsRegister`, using the digest from `translatableResource`), and
  undo removes it (`translationsRemove`). Shopify only offers a field for translation once its main-language SEO title or description has been set, so a
  field without one is listed under "need a hand edit" in the preview rather than failing the batch at apply time. A
  translated handle (`/fr/products/chemise-en-lin`) is also a hand edit. Market folders
  such as `/en-ca/` or `/fr-ca/`, schema and alt text on translated pages, Wix, and Shopify while the flag is off stay
  under "need a hand edit", with the text to copy and, on Shopify, a link to Translate & Adapt (Wix: Multilingual's
  Translation Manager). Wix's translation API keys content by per-site schema ids that its docs don't list for store
  products, so Wix writes wait until those can be checked against a real site.

## More CMSs

| CMS | How it connects | What it can set |
| --- | --- | --- |
| Ghost | Admin API key + admin URL pasted in the report (signed 5-minute JWT per call) | meta/OG title and description, canonical, OG image, JSON-LD in a marked block of the post's code injection, feature image alt. Tag pages (`/tag/<slug>/`) write the tag's own SEO fields; author pages and paged lists (`/page/2/`) are hand edits |
| Contentful | Personal access token + space + environment | fields found by name (`seoTitle`, `metaDescription`, …) on the entry or a linked SEO entry; republished only when the entry had no other pending edits |
| Sanity | Editor token + project + dataset | `seo.metaTitle`-style paths found on the document; patches the published document. With a document per language (`language` field), each URL is matched to its own language's document; unprefixed URLs use the home page's `<html lang>` |
| HubSpot | OAuth app (`HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`, scope `content`) | site pages, landing pages and blog posts: HTML title, meta description, canonical, JSON-LD in a marked block of head HTML |
| Wix | Wix app (`WIX_APP_ID`, `WIX_APP_SECRET`) | blog posts (draft then publish) and store products: title and description tags, on Catalog V1 and V3 stores (version read once per batch from `GET /stores/v3/provision/version`; V3 writes send the product's current `revision`). Other pages get guided steps |
| Squarespace | none (Squarespace has no SEO API) | guided, page-by-page steps with the exact values and copyable JSON-LD |

The site's platform is detected from the generator tag and asset hosts, and the report shows guided steps for
Squarespace and Wix.

### Undo and drafts (Contentful, Sanity, Ghost, Strapi, Payload, Storyblok, DatoCMS)

Undo never publishes an owner's draft. On Contentful, Strapi, Payload, Storyblok and DatoCMS no API call restores the
published copy while keeping a newer draft, so undo changes the draft only and `undoLimit` says our change is still
live, with the publish step to finish it, until the published copy no longer shows our value. Sanity patches the
published document and, in the same transaction, any open draft whose field still matches it, so publishing that draft
keeps the fix; a field the owner edited in the draft is left alone. Ghost has no separate draft of a published post.

Writes are refused if the page changed since it was read, using Contentful's `X-Contentful-Version`, Sanity's
`ifRevisionID`, Ghost's `updated_at` and DatoCMS's `meta.current_version`. Strapi, Payload, Storyblok, Duda and Ghost
tags have no version check in their API (Ghost tags compare `updated_at` just before writing). Duda also has no way to
read its published copy, so it has no `undoLimit`.

Owner steps: register a HubSpot public app (redirect `https://seofixkit.com/api/fix-connections/hubspot/callback`) and a
Wix app (redirect `https://seofixkit.com/api/fix-connections/wix/callback`), then set the four secrets above. The Wix app needs the v1 product permissions and, for Catalog V3 stores, "Read v3 catalog" and "Manage v3 catalog" (Stores) in its permissions page; without them V3 stores refuse product changes.

## WordPress plugin 1.4.0: 404s, redirects and site schema

- The plugin logs up to 500 addresses that return 404 (path, hits, last time, referring page; no visitor data) and
  serves redirects stored in the `seofixkit_redirects` option (301 or 302, same host only).
- The report lists the 404s with a suggested target from the crawled pages, and saves one redirect or all suggested ones.
- Site-wide schema: one Organization + WebSite graph built from the report (brand name, logo, social profiles, language)
  with the `/#organization` and `/#website` IDs that Yoast and Rank Math use, so the nodes merge instead of duplicating.
  The plugin prints it on every page.

## More apply targets

| CMS | Connect with | What changes |
| --- | --- | --- |
| BigCommerce | Store hash + store-level API token (Products and Content modify; Storefront API Tokens and Storefront API Customer Impersonation Tokens optional) | products, categories and web pages: page title and meta description. Each URL is matched through the storefront GraphQL `site.route` (one call, with a private storefront token, scope `Unauthenticated`, minted per batch for the channel whose site matches the connected domain) when the account can mint one, else by listing the catalogue page by page until the URL turns up, at most once per batch, with no size cap. A `429` waits for `X-Rate-Limit-Time-Reset-Ms` (up to 15 s) and retries up to three times |
| Magento (Adobe Commerce) | Store address + integration access token | products, categories and CMS pages: meta title and meta description, on the default store view only. Each URL is matched to its store view from `/store/storeConfigs` (store code folder or country domain); other store views, and addresses no store view serves, are hand edits |
| Strapi | Strapi address + collections + API token | entries matched by `slug`, fields of the shared `seo` component |
| Storyblok | Space ID + region + personal access token | stories matched by full slug, an `seo` object or top-level SEO fields; republished only when it had no pending changes |
| Duda | Site ID + partner API user and password | page SEO title and description; optional publish |
| Payload | Payload address + collections + users collection + API key | documents matched by `slug`, the SEO plugin's `meta` group (or top-level SEO fields); drafts stay drafts |
| DatoCMS | API token with write access | records of any model that has a slug field and an SEO field, in the project's main locale; published records are republished |
| Framer | none (no SEO API) | guided page-by-page steps |

Magento, Strapi and Payload addresses go through the private-address guard like WordPress and Ghost.

## Internal links

The "Internal link opportunities" finding lists unlinked mentions of weak pages on stronger pages. On WordPress each one
is an apply row (`link:<target URL>`, value = the words to link): the first plain-text mention outside links, headings,
code and comments becomes a link, in the block editor content through the core REST API. Applying twice adds nothing,
the live check looks for the link on the page, and undo removes it.

## Ask this report

Paid reports get a question box answered from the report's own findings and pages (`POST /api/reports/:id/assistant`,
also `POST /v1/audits/:id/ask` and the `ask_audit` MCP tool). Each question costs $0.05 from the plan's monthly
allowance.

## Google Docs add-on

`integrations/google-docs` is an editor add-on that sends the open document to `POST /v1/draft-check` with the user's
API key. Publishing it needs a Google Cloud project and Marketplace review (steps in its README).

Images go out as `<img alt="…">` from each image's alt description (or alt title), inline images included. The
response's `checks.images` (`shared/draft-alt-checks.js`) counts images with no alt, and lists alt text over 100
characters, alt text that is a file name (`IMG_2041.jpg`, `DSC 0042`), keyword stuffing (the search term twice, or four
or more comma-separated terms) and alt text repeated on several images, plus whether any alt mentions the search term.
`alt=""` counts as decorative, not missing. The brief score (`POST /v1/content-briefs/:id/score`, the WordPress
sidebar since plugin 1.10.1) returns the same object as `score.images`.

"Score against the top results" sends `site` and an optional `country` with the brief, as the WordPress plugin does, so
the brief uses that site's search country (`siteMarket`) or the country picked. Both are remembered per document, and
the last values are offered in new documents.

## WordPress plugin 1.5.0: MCP abilities

On WordPress 6.9+, the plugin registers four abilities in the `seofixkit` category, marked public for the WordPress MCP
Adapter: `seofixkit/get-seo-fields`, `seofixkit/set-seo-fields`, `seofixkit/list-404s` and `seofixkit/add-redirect`.
They run with the signed-in user's own capabilities (`edit_post` for SEO fields, `manage_options` for 404s and
redirects).

## Undo on Webflow, Wix and HubSpot

Undo never publishes a customer's own unpublished work. Where that leaves our value on the live page, the undo result
says so and gives the steps to finish.

| Platform | What undo does | When it only warns | Version check on writes |
| --- | --- | --- | --- |
| Webflow CMS items | restores the item and publishes it as the apply did | the item or the site has other unpublished changes, or the customer published a fix we left unpublished. Checked against the item's `/live` copy | none |
| Webflow static pages | restores the settings and publishes the site as the apply did | the same cases. The API has no published copy of page settings, so this goes by the site's `lastUpdated` and `lastPublished` | none |
| Wix blog posts | restores the draft and publishes it | the draft has unpublished edits: only the draft is restored. A post since unpublished is not republished | none |
| Wix store products | restores the product (no drafts) | never | Catalog V3 `revision`; none on V1 |
| HubSpot pages and posts | PATCHes the page, which updates the live copy and the draft | the draft holds an unpublished value for the same setting (the fix is refused then too) | none |
| HubSpot redirects | restores the redirect (no drafts) | never | none |

## Redirects, noindex and Webflow structured data

- `redirect` (value: a page on the same site) sends the page's path to another page with a 301. WordPress stores it in
  the plugin's redirect map, also for paths with no post (a gone page); the edge Worker answers it before the origin.
  The live check reads the first redirect hop.
- `robots` (value: `noindex, follow`, `index, follow`, …) is written into Yoast SEO, Rank Math, SEOPress, All in One
  SEO or The SEO Framework, or printed through `wp_robots` when none is active. With Slim SEO, Squirrly SEO or
  SmartCrawl active (connector 1.12.0), robots, title, description, canonical and Open Graph fixes are hand edits
  for that plugin and the connector prints none of those tags itself, so a page never gets two. Shopify sets `seo.hidden` (which serves noindex, nofollow and leaves the sitemap). The edge Worker and
  snippet set the robots meta tag.
- Suggested rows: every internal link that returns 404 or 410 gets a redirect to the closest crawled page, and
  indexable search, filter and deep pagination pages get `noindex, follow`. They are listed with the other fixes but
  start unticked, as do internal links.
- Webflow structured data is written to the page's own schema markup (`PUT /beta/pages/{id}/schema-markup`, the
  `pages:write` scope), so Webflow renders it into the served HTML and crawlers that don't run JavaScript see it. That
  field is also the Schema markup field in Page settings, so the fix keeps the owner's schema: our nodes are tagged with
  the JSON-LD keyword `"@index": "seofixkit"` and merged into one `@graph` with the owner's nodes. Reads, previews and
  undo see only our tagged nodes, and clearing removes only them. When the owner's value is in a form that can't be
  merged (several `<script>` blocks, which Webflow returns as `rawJsonLdSchema`), the fix uses the script path below
  instead. On the first native write, the older script copy is taken off that page. If the schema markup endpoint
  isn't available (any 4xx other than 401 and 429, or 501), the fix falls back to one registered inline script
  (`SEOFixKitJsonLd`) in the page header with the JSON-LD in its `data-sfk-jsonld` attribute, keeping the app's other
  page scripts. That fallback needs the `custom_code:read` and `custom_code:write` scopes.

## robots.txt and WordPress crawl cleanup

Two site-wide fix types. Both are set on the site's `/robots.txt` address and start unticked in the preview.

| Fix | WordPress | Shopify | Edge worker |
| --- | --- | --- | --- |
| `robotsTxt` (the whole file) | connector plugin 1.6.0 serves it through the `robots_txt` filter, ahead of Yoast, Rank Math or core | written to the published theme as `templates/robots.txt.liquid`; undo deletes it when it wasn't there | served from the worker before the origin is asked |
| `crawlCleanup` (`attachments`, `feeds`, `replytocom`) | connector plugin switches: attachment pages 301 to their parent post, feeds send `X-Robots-Tag: noindex, follow` and lose the extra head links, reply links drop `?replytocom` | not offered | not offered |

- Any robots.txt that would disallow Googlebot from `/` (directly or through `User-agent: *`) is refused before it reaches the CMS.
- The preview shows the robots.txt as a line diff (added and removed lines).
- Suggested rows: a missing robots.txt (404 or 410) gets an allow-all file with the known sitemaps. Blocked search or AI answer
  crawlers get an `Allow: /` group added to the live file. A 5xx or timeout is never treated as missing.
- The audit flags WordPress crawl waste (attachment pages, post and comment feeds, `?replytocom` links seen in crawled
  pages and links) and suggests the matching cleanup switches.
- WordPress refuses to replace a physical `robots.txt` file in the site root: the preview says to remove or rename it.
- Shopify needs the `read_themes` and `write_themes` scopes, so existing Shopify connections reconnect once. A public
  Shopify app also needs Shopify's approval to write theme files (the `write_themes` exemption, see
  `docs/shopify-app-store.md`). Theme writes are off until `SHOPIFY_THEME_WRITES=true`. Until then, the preview lists
  robots.txt under "need a hand edit", with the text to copy and a link to the theme code editor. If Shopify refuses
  a write, the message explains that reconnecting won't help.
- Live check: robots.txt is fetched and compared. Crawl cleanup is confirmed by the next audit.

## Redirects when an address changes (WordPress plugin 1.7.0)

- When a published post or page changes address (new slug or new parent), the plugin saves a 301 from the old path to
  the new address in the same save. Existing redirects that pointed at the old path are re-pointed, and a redirect from
  the new path is dropped so nothing loops. The redirect list marks these "Made when the address changed".
- Trashing or unpublishing a published page queues its address with the 404s, flagged "Moved to the trash" or
  "Unpublished", so a target can be picked before anyone hits the 404. Restoring it from the trash removes the entry.
- A switch in the WordPress tools panel turns automatic redirects off (`autoRedirects` in `/site-settings`).
- Shopify already creates a redirect when a product, collection or page handle changes in the admin ("Create a URL
  redirect", on by default). SEO Fix Kit never changes Shopify handles, so there's nothing extra to hook there.

## Structured data: start from another page

In the AI fixes panel, "Start structured data from another page" takes one of the report's pages and the address of any
public page whose markup the owner likes (`POST /api/reports/:id/ai-fixes/schema-from-url`).

- `shared/schema-from-url.js` reads that page's JSON-LD and microdata and picks the block with the most page-level
  rich result types (breadcrumbs, `WebSite` and `Organization` don't count).
- The model rewrites it with this page's facts only (`metaFacts`), and lists what it had to drop. Output that still names
  the source site's host is refused. What's left is checked against `RICH_RESULT_RULES`, and missing required fields
  are shown next to the draft.
- The result is saved as a normal `schema` draft, so it goes through the same approve, preview, apply, verify and undo
  flow as the other JSON-LD fixes. Paid plans only, $0.08 from the monthly allowance, charged only once the source page
  has markup.

## Templates by page type

"Templates by page type" in the CMS fixes panel holds one pattern per page type (product, category, article and the
other types from `pageTypeOf`) for titles, meta descriptions and image alt text, such as
`{product} – {brand} | {shop}`.

- `shared/meta-templates.js` fills in `{name}` (alias `{product}`, `{title}`: the H1, else the first part of the
  title), `{category}` (the parent folder in the address), `{brand}`, `{shop}` (alias `{site}`: the owner's value, else
  the title suffix most pages share), `{excerpt}` (descriptions; trimmed to fit) and `{n}` (alt text image number). A
  token the page lacks is dropped with its separator, and a title that would be cut off loses its last part.
- By default only pages with a missing, cut-off, too-short or duplicate title or description change; "Also replace
  titles and descriptions that are already fine" covers every page of that type. Alt text only fills images with no alt.
- Saved sets live in `meta_template_sets` (one per owner and site). Their ops (issue ids `template-<type>-<field>`) join
  the CMS fix candidates, so they go through the normal preview, apply, verify and undo flow.
- With "Each week, apply the templates to new pages" on, the `runMetaTemplates` scheduled task takes the newest audit of
  the site at most once every 6.5 days, applies the template ops (up to 100) through the saved connection and records a
  normal undoable application. Pages that already carry the template's value are left alone. It stops when the Fix
  Pack or plan has ended or the connection is gone, and the panel shows the last run's result.

## IndexNow for customer sites

Each site gets its own IndexNow key (`indexNowKeyFor`: an HMAC of the site host with `INDEX_NOW_SITE_SECRET`, else
`FIX_APPLY_ENCRYPTION_KEY`, so nothing is stored). The `indexNowKey` site op (on `<origin>/robots.txt`) puts the key
file at `<origin>/<key>.txt`:

| Target | How |
| --- | --- |
| WordPress | plugin 1.8.0 serves it from the `indexNowKey` site setting |
| Edge worker | served from the worker's fix map |
| Shopify | a URL redirect from `/<key>.txt` to `https://seofixkit.com/indexnow/<key>.txt`, which echoes the key (needs the `read_online_store_navigation` and `write_online_store_navigation` scopes, so stores reconnect once) |

- The CMS panel checks the live key file each time it loads (`indexNowStatus`: live, missing or mismatch). A missing
  or mismatched file adds the op as a fix (issue id `suggest-indexnow`), and verify fetches the file and compares it.
- After every applied change (by hand or by the weekly template run), `pingIndexNow` re-checks the key file and, only if
  it matches, posts the changed page addresses to `api.indexnow.org`, which shares them with Bing, Yandex, Seznam and
  Naver. The result is kept on the application (`result.indexNow`). No Bing connection is needed.

## Content signals and Markdown links

- The `contentSignal` site op (on `<origin>/robots.txt`) holds the owner's Content Signals choice, such as
  `search=yes, ai-input=yes, ai-train=no` (only `search`, `ai-input` and `ai-train`, each `yes` or `no`). The CMS panel
  suggests that value, unticked, when the live robots.txt has no `Content-Signal` line.
- WordPress plugin 1.9.0 stores it in site settings, sends it as a `Content-Signal` header on pages and Markdown
  responses, and adds the line to the `User-agent: *` group of robots.txt. The edge worker does the same from its fix
  map. Verify reads the line back from robots.txt.
- Both the plugin and the edge worker now send `Link: <page>; rel="alternate"; type="text/markdown"` on HTML pages, so
  agents can find the Markdown version they already serve for `Accept: text/markdown`.

## WordPress dashboard widget and Google Analytics tag (plugin 1.10.0)

- "Show Google search clicks, top searches and top pages on the WordPress dashboard" in the WordPress tools panel sends
  the plugin a site key (an HMAC of the connection id) and `https://seofixkit.com/api/wordpress/dashboard`. The
  plugin only accepts a seofixkit.com address. Its dashboard widget calls that route with the key at most every 6 hours
  and shows 28-day clicks, impressions, click rate and position against the 28 days before, plus the top 5 searches
  and pages.
- `GET /api/wordpress/dashboard` (`worker/lib/wordpress-dashboard.js`) checks the key, that the connection still
  exists, a paid plan, and the owner's Google connection and Search Console property for the site, then runs four
  Search Analytics queries. Turning the widget off removes the key from the plugin.
- An optional GA4 measurement ID (`G-…`) makes the plugin print Google's tag in `wp_head`. It stays off when Site Kit,
  MonsterInsights or ExactMetrics is active, and the panel says so.

## Autopilot

Pro and Agency Workspace accounts can turn on Autopilot from the CMS panel on a report. After each new audit of a connected site, a scheduled run:

1. reads the fix candidates and previews them against the CMS, exactly as the manual flow does;
2. keeps only the kinds the owner allowed (titles, meta descriptions, image alt text, structured data), at most 3 a page and 20 a run;
3. applies them with the preview values as the expected "before", so a page edited in the meantime is left alone;
4. fetches each live page and undoes any change that didn't show;
5. records the run (`autopilot_runs`) and emails the owner what changed.

If more than half of a run's changes (4 or more) have to be undone, Autopilot pauses itself and says why. It also stops when the plan ends or the CMS connection goes. Settings: `GET`/`PUT /api/reports/:id/autopilot`.

## Rate limits

Every CMS adapter except BigCommerce (which has its own retry in `commerce.js`) gets its request function through
`rateLimitedRequest` (`shared/fix-apply/rate-limit.js`, wired in `adapterFor`). A 429 is retried up to three tries,
waiting for `Retry-After`, `X-RateLimit-Reset`, `X-Rate-Limit-Time-Reset-Ms`, `X-Contentful-RateLimit-Reset` or
HubSpot's `X-HubSpot-RateLimit-Interval-Milliseconds` (at most 30 seconds each). Storyblok
calls are spaced 350 ms apart (3 a second on free spaces). Webflow calls slow to one per `60 s / X-RateLimit-Limit`
once `X-RateLimit-Remaining` runs low. Undo and the automatic restore after a failed batch go through the same
request function, so they wait too.

If the limit outlasts every retry:

- While pages are found or read (preview, or apply before anything is written), the whole batch stops with HTTP 429,
  `code: "CMS_RATE_LIMITED"` and `rateLimited: true`. Nothing is listed as a hand edit and nothing is changed.
- During the writes, the restore first waits out the vendor's window (its reset header, or 60 seconds when it sends
  none; at most 60 seconds), then puts the written pages back. The page whose write was refused is read first and
  restored too if any of its fields changed, because many writes take several requests (Webflow schema then SEO,
  Contentful or Wix save then publish), so a limit can hit half way through. The 502 carries `rateLimited: true`, `rolledBack` and
  `restoreErrors`. If some pages could not be put back, it also carries `applicationId`, and the error says how many
  pages still have the new values and to use Undo.
- Autopilot records the run as `rate_limited` and tries the same report again on its next run, unless pages were
  left changed. Then it records `left_changed` ("Couldn't finish, some pages changed"), marks the report handled and
  emails the owner that pages still have the new values, with Undo on the report.
- Undo, "Revert all" and Autopilot's undo of changes that didn't show live wait out the window once (as above), then
  stop at the next refusal instead of trying every remaining page. The result has `rateLimited: true` and a plain
  "N changes were not undone yet. Wait a minute, then undo again." error (HTTP 429 from Revert all).
- When Autopilot can't undo a change that didn't show live, the run lists it under `leftChanged` rather than
  `rolledBack`, and the email says so. The leftovers get their own application (status `partially_rolled_back`,
  with Try undo again, `result.undoOf` naming the run's application), so retrying touches only them. The fixes
  Autopilot kept stay in the original application as `applied`, with their own Undo. Each application's live
  check covers only its own changes, and the leftovers keep the run's applied date, so changes still live show in
  site notes, Proof, golden pages and the agency view until they are undone.

The UI, `/v1` and MCP `apply_cms_fixes` share this handler, so they all get these fields.
