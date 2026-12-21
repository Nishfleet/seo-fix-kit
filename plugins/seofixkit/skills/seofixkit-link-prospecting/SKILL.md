---
name: seofixkit-link-prospecting
description: >-
  Find sites worth asking for a link and run the outreach, through SEO Fix
  Kit's hosted MCP (https://seofixkit.com/mcp): competitor link gap, sites
  ranking and cited by AI answers for your keywords, contacts and a tracked
  pipeline. Use for link building, backlink prospecting or digital PR lists.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Link prospecting

A ranked list of sites to contact, a reason for each, and a pipeline that remembers who you already asked.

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
| `domain_links` | Authority score, referring domains and the link gap against up to 5 competitors |
| `link_opportunities` | One ranked list from the link gap, Google results for your tracked keywords, AI answer citations and your server logs |
| `get_data_asset_ideas` | Original data pages worth publishing to earn links (stats page, price index, benchmark, calculator, map, dataset, survey), from the site's own prices, listings, Search Console queries and competitor pages that earn links |
| `backlink_history` | 12 months of backlinks and referring domains, new and lost (paid, cached) |
| `backlink_report` | Up to 100 backlinks, referring domains, anchors, links new or lost in 30 days, or sites linking to rivals but not you (paid, cached 7 days) |
| `bulk_domains` | Rank, referring domains and organic traffic for up to 200 prospects at once, to sort a long list by strength (paid, cached 7 days) |
| `record_outreach` | Log contacted, replied, won (with `link_url`), lost or skipped |
| `do_not_contact` | Check a contact before pitching; add people who said no or asked to be removed (account-wide, every site and client) |

## Workflow

1. Ask for up to 5 competitors if the user didn't name any. Run `domain_links` with them to see the gap.
2. Run `link_opportunities` for the site's latest audit. Prefer prospects that appear in more than one source, such as one that links to two competitors and is cited by AI answers.
3. Run `do_not_contact` with action `check` for each prospect and drop any that are blocked. Mention it when another of the user's sites emailed them in the last 30 days.
4. For each of the top 10-20, give the reason (which source and evidence), the page on the user's site worth linking to, and a contact if one was found.
5. Draft a short, specific pitch per site that names their page and what the user's page adds. No templates sent in bulk.
6. For links that come to you, run `get_data_asset_ideas` and pick one asset the user's own data can back. Pitch it to the writers it lists once it is live.
7. After the user sends a pitch, log it with `record_outreach`, so it stops coming back. Log replies and wins as they come in. When someone says no or asks to be removed, add them with `do_not_contact` action `add`.

## Rules

- Never send email for the user unless they ask. Show the draft first.
- Skip link farms, paid-link marketplaces and sites with a high spam score in `backlink_history`.
- `link_opportunities` and page-level backlinks need a paid plan. Without one you get counts only: say so and share `upgrade_url`.
