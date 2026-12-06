---
name: seofixkit-weekly-check
description: >-
  A weekly "what moved" check-in for a site, run like an SEO manager would,
  through SEO Fix Kit's hosted MCP (https://seofixkit.com/mcp): Search Console
  clicks and queries this week vs last, rank drops and share of voice, new and
  fixed problems, and the three things to do next. Use for weekly SEO reports,
  status updates or "what changed with our SEO?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Weekly SEO check

One short report each week: what moved, why it probably moved, and what to do next.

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
| `gsc_query` | Clicks, impressions, CTR and position. Run it twice with `startDate`/`endDate`: the last 7 full days, then the 7 days before |
| `gsc_opportunities` | Breakouts, vanished pages, CTR leaks and unindexed pages |
| `serp_insights` | Tracked keyword positions, rank drops, share of voice and its weekly trend, wrong pages ranking |
| `list_audits`, `get_audit_report` | The latest audit against the one before: new and fixed problems, score change |
| `get_site_settings` | Whether the scheduled check ran, uptime, domain and certificate expiry |
| `list_site_notes` | Google updates, fixes applied and deploys in the date range, to explain changes |
| `add_site_note` | Log what you found, so next week's check has context |

## Workflow

1. Pick the site with `list_sites`. Search Console data can lag 2-3 days, so end the week 3 days ago.
2. Pull this week and last week from `gsc_query` with dimensions `query` and then `page`. Work out the change in clicks, impressions and average position, both for the whole site and for each of the top movers.
3. Read `serp_insights` for rank drops and the share-of-voice trend, and `get_audit_report` from the latest two audits for new and fixed problems.
4. Check `list_site_notes` for the same dates. Tie each big move to a likely cause: a Google update, a deploy, a fix, a lost page or a seasonal query. Say when the cause is a guess.
5. Write the report:
   - **Headline:** clicks and impressions this week vs last, with the change in percent.
   - **What moved:** the top 5 queries and pages up and the top 5 down, with the numbers.
   - **Problems:** new and fixed since the last audit, and anything down or expiring from `get_site_settings`.
   - **Next 3 actions:** concrete, each tied to a number above.
6. Save one line with `add_site_note` only after the user agrees, for example "Week of 2026-12-07: clicks -12%, lost /pricing for 'x'".

## Rules

- Use exact numbers from the tools. Don't round a fall into "stable".
- Search Console needs a Fix Pack, Pro or Agency Workspace. If it's not connected, report what the other tools show and share `connect_url`.
- Keep the report under 300 words unless the user asks for more.
