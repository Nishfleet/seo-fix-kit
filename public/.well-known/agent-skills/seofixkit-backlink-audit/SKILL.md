---
name: seofixkit-backlink-audit
description: >-
  Audit a site's backlinks and find what to fix or win back, through SEO Fix Kit's
  hosted MCP (https://seofixkit.com/mcp): authority, referring domains, 12 months
  of new and lost links, broken and spammy links, and the gap against competitors.
  Use for backlink audits, lost links or link profile health.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Backlink audit

The state of the link profile, what was lost, and what to do about it.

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
| `domain_links` | Authority score, referring domains, strongest linking sites, gap against up to 5 competitors |
| `backlink_history` | Live, broken and lost backlinks, spam score, and 12 months of new and lost referring domains (paid, cached) |
| `backlink_report` | Up to 100 backlinks, referring domains, anchors, links new or lost in 30 days, or sites linking to rivals but not you (paid, cached 7 days) |
| `link_opportunities` | Sites worth asking next |
| `record_outreach` | Log a reclaim or outreach attempt |

## Workflow

1. Run `domain_links` with the user's main competitors, then `backlink_history`.
2. Report the trend: referring domains this month vs 12 months ago, and the months with big losses.
3. **Broken backlinks** point at pages that now 404. Redirect each target URL to the closest live page, mapped to the repo's redirect config.
4. **Lost links** from strong sites are worth a polite note if the page still exists.
5. **Spam:** list links with a high spam score. Google mostly ignores them, so only suggest a disavow file if there's a manual action or clear paid-link history.
6. Finish with the top 10 from `link_opportunities`.

## Rules

- `backlink_history` uses two paid calls per new domain, then caches. Say so first.
- Don't recommend buying links.
