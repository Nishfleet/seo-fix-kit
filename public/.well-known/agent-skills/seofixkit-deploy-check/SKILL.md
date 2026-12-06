---
name: seofixkit-deploy-check
description: >-
  Catch SEO regressions from a deploy, through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): audit before and after, then compare titles,
  canonicals, noindex, structured data, status codes and scores page by page. Use
  around releases, migrations, redesigns or framework upgrades.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Deploy check

Prove a release didn't break SEO, or find exactly what it broke.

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
| `start_audit`, `get_audit` | One audit before the deploy, one after |
| `get_audit_report` | Includes the change since the previous audit: page changes, critical changes, new and fixed problems |
| `list_audits` | Find the before audit |
| `add_site_note` | Mark the deploy on the trend charts |

## Workflow

1. Before the deploy, run `start_audit` (or use the latest audit if it's recent).
2. After the deploy, run another `start_audit` and read `get_audit_report`.
3. Treat these as blockers: new noindex, canonical changes, titles gone, structured data removed, 4xx or 5xx on pages that were 200, robots.txt changes.
4. Map each regression to the commit that caused it, and fix or revert.
5. With the user's OK, add a site note like "Deployed v2.3: new header" so later traffic changes have context.

## Rules

- Compare the same pages. A crawl that hit different pages isn't a regression.
- Don't roll back a release yourself. Tell the user what broke and the fix.
