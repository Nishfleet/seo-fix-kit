# Fixes in the customer's CMS

Paid reports can push fixes straight into WordPress, Shopify and Webflow (`shared/fix-apply/`), or ship them at the
edge (Cloudflare Worker or a script tag) when there is no CMS access. Every apply previews first, keeps a snapshot,
checks the live page afterwards, re-audits, and can be undone.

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

## More CMSs

| CMS | How it connects | What it can set |
| --- | --- | --- |
| Ghost | Admin API key + admin URL pasted in the report (signed 5-minute JWT per call) | meta/OG title and description, canonical, OG image, JSON-LD in a marked block of the post's code injection, feature image alt |
| Contentful | Personal access token + space + environment | fields found by name (`seoTitle`, `metaDescription`, …) on the entry or a linked SEO entry; republished only when the entry had no other pending edits |
| Sanity | Editor token + project + dataset | `seo.metaTitle`-style paths found on the document; patches the published document |
| HubSpot | OAuth app (`HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`, scope `content`) | site pages, landing pages and blog posts: HTML title, meta description, canonical, JSON-LD in a marked block of head HTML |
| Wix | Wix app (`WIX_APP_ID`, `WIX_APP_SECRET`) | blog posts (draft then publish) and store products: title and description tags. Other pages get guided steps |
| Squarespace | none (Squarespace has no SEO API) | guided, page-by-page steps with the exact values and copyable JSON-LD |

The site's platform is detected from the generator tag and asset hosts, and the report shows guided steps for
Squarespace and Wix.

Owner steps: register a HubSpot public app (redirect `https://seofixkit.com/api/fix-connections/hubspot/callback`) and a
Wix app (redirect `https://seofixkit.com/api/fix-connections/wix/callback`), then set the four secrets above.

## WordPress plugin 1.4.0: 404s, redirects and site schema

- The plugin logs up to 500 addresses that return 404 (path, hits, last time, referring page; no visitor data) and
  serves redirects stored in the `seofixkit_redirects` option (301 or 302, same host only).
- The report lists the 404s with a suggested target from the crawled pages, and saves one redirect or all suggested ones.
- Site-wide schema: one Organization + WebSite graph built from the report (brand name, logo, social profiles, language)
  with the `/#organization` and `/#website` IDs that Yoast and Rank Math use, so the nodes merge instead of duplicating.
  The plugin prints it on every page.
