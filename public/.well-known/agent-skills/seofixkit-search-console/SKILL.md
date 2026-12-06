---
name: seofixkit-search-console
description: >-
  Query your own Google Search Console from your coding agent through SEO Fix Kit's
  hosted MCP (https://seofixkit.com/mcp): sign in once in the browser, no Google
  Cloud project or API key. Use for clicks, impressions, CTR, rankings, striking-
  distance pages, CTR leaks, comparison and question searches, cannibalization,
  indexing, canonicals and sitemaps, then fix them in the codebase.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  connect: https://seofixkit.com/beta/sites
  credits: Workflows adapted from the google-search-console skill in github.com/Illyism/seo-skills (MIT).
  version: 1.0.0
---

# Search Console

First-party Search Console data in your agent, read-only, from your SEO Fix Kit account.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Windsurf: `{ "mcpServers": { "seofixkit": { "serverUrl": "https://seofixkit.com/mcp" } } }`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. Connect Search Console once at https://seofixkit.com/beta/sites (read-only Google sign-in, no Google Cloud setup). Search Console data needs a Fix Pack, Pro or Agency Workspace.

Call `gsc_list_properties` first and pick the property for the repo's production domain (prefer `sc-domain:`). If it returns `connect_url`, send the user there and retry.

## Tools

| Tool | Returns |
| --- | --- |
| `gsc_list_properties` | Properties in the connected Google account |
| `gsc_opportunities` | Every workflow below in one call: striking distance, CTR leaks, breakouts and fan-out, comparison and question searches, cannibalization, vanished pages, unindexed pages, sitemap errors |
| `gsc_comparison_queries` | vs, alternatives, compare, switch-from searches at positions 4-20 or with few clicks, each with `action` (update or create) and `suggestedPath` |
| `gsc_question_queries` | who/what/how/can/does... searches with high impressions and few clicks, the ranking page and the heading to add |
| `gsc_query` | Search Analytics rows: `period` (`7d`, `28d`, `90d`, `12m`, `16m`) or `startDate`/`endDate`, `dimensions` (`query`, `page`, `date`, `country`, `device`, `searchAppearance`), `filters`, `searchType`, `limit` up to 5000, `offset` |
| `gsc_inspect_url` | URL Inspection for up to 25 URLs: indexed or not and why, canonicals, robots.txt, last crawl, rich result issues |
| `gsc_list_sitemaps` | Submitted vs indexed counts, warnings, errors, last download |
| `gsc_submit_sitemap` | Submit a sitemap to Google, when the user allowed sitemap submits |

Bing works the same way through the user's connected Bing Webmaster Tools: `bing_list_sites`, `bing_queries`, `bing_pages`, `bing_traffic`, `bing_crawl_issues`, `bing_inspect_url`, `bing_list_sitemaps`, `bing_submit_sitemap`, `bing_submit_urls` and `bing_ai_citations` (from an exported AI Performance CSV).

The same account also gives you `page_check`, `start_audit`, `get_audit_issues` and `get_audit_report` for real-browser audits with a fix for each problem.

Use exact numbers, queries and URLs from the results. Map every URL to its file in the repo before editing. Never commit raw query dumps to a public repository.

## Workflows

Start with `gsc_opportunities`; drop to `gsc_query` for custom cuts. When `next_offset` comes back, page with `offset`.

1. **Striking distance (positions 5-20).** Rank non-brand pages by impressions. Compare the top 1-3 with the live top 3: align `<title>`, H1 and opening, add the sections or tables they miss, add contextual internal links.
2. **CTR leaks (positions 1-8).** Flag non-brand CTR under the floor for the position: 1-1.5 under 14%, 1.6-2.5 under 7%, 2.6-3.5 under 4.5%, 3.6-5.5 under 2.5%, 5.6-8 under 1.2%. Check `searchAppearance` for AI Overview or ad distortion, then rewrite the title (40-55 characters, main query first) and meta description (135-155 characters).
3. **Comparison searches.** For `action: "update"`, add a side-by-side table, pricing, honest pros and cons, who each suits and how to switch. For `action: "create"`, build a dedicated page at `suggestedPath`: you vs the competitor, the competitor's alternatives, or competitor A vs B with you included.
4. **Question searches.** On each ranking page, add the relevant questions as H2 or FAQ entries with a direct 40-60 word answer underneath, then FAQPage JSON-LD for them.
5. **Breakouts and fan-out.** New or tripled queries and 5+ word questions: tighten headings if covered, add a Q&A section if buried, ship a dedicated route if the wrong page ranks.
6. **Cannibalization (90 days).** Two or more URLs each taking 15%+ of impressions at average position 4+: merge with one 301, fix canonicals, or split intents.
7. **Index and sitemaps.** Fix what `index.notIndexed` and `sitemaps` report in code: robots.txt blocks, stray noindex, 4xx/5xx, canonical mismatches, orphaned pages. Re-inspect priority money pages and new URLs with `gsc_inspect_url`.
