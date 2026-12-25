---
name: seofixkit-rank-on-ai
description: >-
  Get a brand named and cited more often in AI answers, through SEO Fix Kit's
  hosted MCP (https://seofixkit.com/mcp): run buyer prompts across the AI answer
  engines SEO Fix Kit has switched on, see who gets mentioned and cited, track the
  trend, and fix what keeps the site out. Nothing can promise a spot in an AI
  answer. Use for "rank on ChatGPT", AI visibility, GEO or LLM share of voice.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.1.0
---

# Get named in AI answers

Which AI answers mention the brand, which cite the site, who wins instead, and what to change. No one can promise a spot in an AI answer: every figure here comes with the questions behind it, so judge it on those.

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
| `ai_visibility_explore` | Run one buyer prompt across chosen engines now. Shows the cost first |
| `get_ai_visibility` | Tracked prompts: mention rate, citation rate, position, share of voice, sentiment, wrong facts, cited sources |
| `get_ai_visibility_trend` | The same over time, per engine |
| `track_ai_visibility` | Start tracking a site: brand, competitors, buyer questions, engines (Pro and Agency) |
| `update_ai_visibility` | Change the questions, competitors or engines, or pause tracking |
| `serp_insights` | Google AI Overviews on tracked keywords and whether the site is cited |
| `get_audit_issues` | AI answer readiness and crawler access problems to fix |

## Workflow

1. Agree 5-15 prompts a buyer would type, like "best X for Y" or "X vs Y". Use the user's words, not keywords.
2. Run `ai_visibility_explore` for one or two prompts to show the picture. Then read `get_ai_visibility` for the tracked set.
3. For each engine, report: is the brand mentioned, is the site cited, who is mentioned instead, and which sources the answer cites.
4. The cited sources are the levers. If answers cite Reddit threads, review sites or list articles, those are the places to earn a mention. If they cite competitors' own pages, compare those pages with the user's.
5. Fix the site side with `get_audit_issues`: AI crawler access, answer-first sections, facts with sources, and pages for the comparisons buyers ask about.
6. Check `get_ai_visibility_trend` after a few weeks. Moves of a few points are often noise. Say so instead of calling them wins.

## Rules

- Each explore run and each tracked run is a paid call within the plan's allowance. Say how many before running.
- Never promise a mention. AI answers vary from run to run.
- Wrong facts about the brand are worth fixing first: correct the source pages the answer cites.
