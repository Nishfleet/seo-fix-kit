---
name: seofixkit-keyword-gap
description: >-
  Find the searches competitors win and you don't, and the money pages to build,
  through SEO Fix Kit's hosted MCP (https://seofixkit.com/mcp): up to 5
  competitors' keywords against yours in one list, keyword value and page-one
  checks, comparison and question searches from your own Search Console. Use for
  keyword research, content gaps, competitor keywords or "what should we write?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.1.0
---

# Keyword gap and money pages

Which searches to go after next, ranked by value, with the page that should rank for each.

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
| `find_competitors` | The domains that keep showing up for the site's keywords. Reads stored results first at no cost; pass `source: "stored"` to never spend |
| `keyword_gap` | Up to 5 competitors at once: keywords they rank for in the top 20 where the site ranks lower or not at all, branded terms removed, grouped by intent, with volume, CPC, difficulty and each competitor's position and URL |
| `keyword_metrics` | Volume, CPC, difficulty, intent and `clickValue` for up to 100 keywords, to size pages like "X vs Y" before writing them |
| `serp_results` | Google's top 10 for one term, the site's position, AI Overview citations and features such as People Also Ask |
| `keyword_research` | `mode: "related"` returns up to 100 keywords for a seed with volume, difficulty, CPC and intent |
| `gsc_comparison_queries` | "vs", "alternative" and "switch from" searches you already get impressions for, with `suggestedPath` |
| `gsc_question_queries` | Questions with high impressions and few clicks, and the heading to add |

## Workflow

1. Get the site's latest audit with `list_audits`. If the user named no competitors, run `find_competitors` and confirm 1-5 of them.
2. Run `keyword_gap` once with all of them. Branded terms are already removed.
3. Lead with the commercial and transactional groups. Rank by `monthly × cpc`, and by how many competitors rank, since a keyword three rivals win is a proven one.
4. Add `gsc_comparison_queries` and `gsc_question_queries`. Google already shows the site for these, so they're the quickest wins.
5. For a page you're unsure about, size its keywords with `keyword_metrics`, and check page one with `serp_results`. If page one is all big brands or the AI Overview answers it fully, say so.
6. For each top keyword, say whether an existing page should rank (update it) or a new page is needed (give the path), plus the one thing the page needs most.
7. Show the list before writing any content. Build pages only for the keywords the user picks.

## Rules

- `keyword_gap` costs one paid call per new domain, the site included. `keyword_metrics`, `serp_results` and `keyword_research` cost one per new list, term or seed. Repeats within the cache window (6-30 days) are free. Tell the user how many new calls you'll make before you run them.
- Never claim a page will rank. Give the search volume and the current position.
- Needs a paid plan. Search Console tools need it connected; share `connect_url` if not.
