---
name: seofixkit-competitor-strategy
description: >-
  Reverse-engineer how competitors win search, through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): who your real search competitors are, how big
  they are, the keywords and page groups they win that you don't, their links,
  and a weekly content plan to catch up. Use for competitor analysis, "how does
  X rank?" or "why are they beating us?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Competitor strategy

Who you're really up against in Google, what they do that works, and a plan to close the gap.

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
| `find_competitors` | Domains that keep showing up for the site's keywords, with their share. Stored results first at no cost |
| `keyword_gap` | Keywords up to 5 competitors win where the site doesn't, by intent, plus each competitor's keyword count and estimated traffic |
| `competitor_playbook` | With a competitor's Top Pages CSV or URL list: the page groups the site doesn't cover, ranked by traffic, as a weekly content calendar. No data calls |
| `backlink_history` | Any domain's referring domains and backlinks, with 12 months of new and lost referring domains |
| `serp_insights` | Share of voice against competitors on the site's tracked keywords, and topic clusters |
| `get_ai_visibility` | Whether AI answers cite the site or its competitors for tracked questions |

## Workflow

1. Get the site's latest audit with `list_audits`. Run `find_competitors`. Search competitors often differ from business rivals: say which ones surprised you.
2. Pick up to 5 and run `keyword_gap`. From `competitors`, compare each domain's keyword count and estimated traffic with the site's.
3. Name each competitor's winning pattern from its gap keywords and URLs, such as comparison pages, templated location pages, a glossary or free tools.
4. If the user has a competitor's Top Pages export (or a list of its URLs), run `competitor_playbook` for the page groups to copy, in order.
5. Run `backlink_history` on the site and the strongest competitor. Say whether the gap is mostly content or mostly links.
6. Add `serp_insights` share of voice, and `get_ai_visibility` if AI visibility is tracked.
7. End with a plan of at most 5 moves, each tied to the evidence above. Show it before building anything.

## Rules

- `find_competitors` spends only when stored results find fewer than 3 domains. `keyword_gap` costs one paid call per new domain, and `backlink_history` one per new domain. Say how many new calls you'll make first.
- Report estimated traffic as an estimate, never as fact. Never claim a move will rank.
- Needs a paid plan.
