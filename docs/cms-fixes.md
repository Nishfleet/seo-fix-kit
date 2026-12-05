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
