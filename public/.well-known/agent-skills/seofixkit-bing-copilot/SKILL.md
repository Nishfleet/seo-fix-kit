---
name: seofixkit-bing-copilot
description: >-
  Grow search traffic from Bing and Microsoft Copilot through SEO Fix Kit's hosted
  MCP (https://seofixkit.com/mcp) and the user's own Bing Webmaster Tools: queries,
  pages, crawl issues, Copilot citations, and instant URL and sitemap submission. Use
  for Bing SEO, Copilot visibility or IndexNow-style submits.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Bing and Copilot

Bing data is free and often ignored. It also feeds Copilot and other AI answers.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. Call `list_sites` and use a verified site. If a tool returns `connect_url` or `upgrade_url`, give it to the user and stop until they're back.

## Tools

| Tool | Use |
| --- | --- |
| `bing_list_sites` | Sites in the connected Bing Webmaster account |
| `bing_queries`, `bing_pages` | Clicks, impressions and position by query and page |
| `bing_traffic` | Daily traffic trend |
| `bing_crawl_issues` | Crawl errors Bing found |
| `bing_inspect_url` | How Bing sees one URL |
| `bing_ai_citations` | Copilot citations from an exported AI Performance CSV |
| `bing_submit_urls`, `bing_submit_sitemap` | Submit changed URLs or a sitemap |

## Workflow

1. Pick the site with `bing_list_sites`. If it returns `connect_url`, send the user there.
2. Compare `bing_queries` with Google (`gsc_query`) for the same period. Queries that rank on one engine and not the other are quick wins.
3. Fix what `bing_crawl_issues` reports in the repo.
4. Ask the user to export Bing's AI Performance CSV and pass it to `bing_ai_citations`. Report which pages Copilot cites.
5. After a deploy, submit the changed URLs with `bing_submit_urls`.

## Rules

- Bing tools need a Fix Pack, Pro or Agency Workspace and the user's Bing API key saved in their account.
- Only submit URLs that changed. Bing has a daily quota.
