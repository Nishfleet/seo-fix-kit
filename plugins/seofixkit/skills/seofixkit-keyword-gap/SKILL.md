---
name: seofixkit-keyword-gap
description: >-
  Find the searches competitors win and you don't, and the money pages to build,
  through SEO Fix Kit's hosted MCP (https://seofixkit.com/mcp): a competitor's
  ranked keywords against yours, related keywords with volume, difficulty and
  CPC, comparison and question searches from your own Search Console. Use for
  keyword research, content gaps, competitor keywords or "what should we write?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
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
| `keyword_research` | `mode: "ranked"` with a competitor domain returns its ranked keywords plus `gap`: its top-20 keywords where the site ranks lower or not at all. `mode: "related"` returns up to 100 keywords for a seed with volume, difficulty, CPC and intent |
| `gsc_comparison_queries` | "vs", "alternative" and "switch from" searches you already get impressions for, with `suggestedPath` |
| `gsc_question_queries` | Questions with high impressions and few clicks, and the heading to add |
| `serp_insights` | Who ranks for your tracked keywords, share of voice, topic clusters |

## Workflow

1. Get the site's latest audit with `list_audits`. Ask for 1-3 competitors if none were named.
2. Run `keyword_research` in ranked mode for each competitor. Combine the `gap` lists and drop branded terms (the competitor's name and products).
3. Group what's left by intent: buying (pricing, "best", "vs", "alternative", "for <audience>"), comparing, and learning. Value each keyword as volume × CPC, and lead with the buying group.
4. Add `gsc_comparison_queries` and `gsc_question_queries`. These are searches Google already shows the site for, so they're the quickest wins.
5. For each top keyword, say whether an existing page should rank (update it) or a new page is needed (give the path), plus the one thing the page needs most.
6. Show the list before writing any content. Build pages only for the keywords the user picks.

## Rules

- Each new seed or domain is one paid call from the plan's monthly data allowance, and repeats within 14-30 days are free. Tell the user how many new calls you'll make before you run them.
- Never claim a page will rank. Give the search volume and the current position.
- Needs a paid plan. Search Console tools need it connected; share `connect_url` if not.
