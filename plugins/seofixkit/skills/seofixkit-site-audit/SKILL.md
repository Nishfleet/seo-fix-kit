---
name: seofixkit-site-audit
description: >-
  Audit a site or one page in a real browser with SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp) and fix every problem in the codebase: titles,
  meta, headings, canonicals, structured data, speed, accessibility, AI crawler
  access. Use when asked to audit, check or fix the SEO of a site or page.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Site audit and fix

A real-browser audit with evidence and a fix for each problem, applied in the repo.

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
| `add_site` | Add the site if `list_sites` doesn't have it; returns the DNS record, meta tag or file that verifies it |
| `verify_site` | Check the verification now, after the record or tag is live |
| `page_check` | One public URL, about 20 seconds. Good for a page you just changed |
| `start_audit` | A multi-page crawl of a verified site. Returns `audit_id` |
| `get_audit` | Poll until `status` is `complete` |
| `get_audit_issues` | Every problem with evidence, affected URLs and the fix |
| `get_audit_report` | Score, per-page scores and the repair plan in priority order |
| `compare_reports` | What was fixed, what is new and how the score moved between two kept reports |
| `ask_audit` | A plain-language question about one audit, answered from its findings |
| `list_audits` | Past audits, to compare before and after |

## Workflow

1. Find the production domain from the repo (config, `package.json` homepage, deploy settings). Ask the user if it's unclear.
2. Run `start_audit` for a whole site, or `page_check` for one URL. Poll `get_audit` every 20-30 seconds, not faster.
3. Read `get_audit_report` and work the repair plan top down. Critical problems first, then the ones with the largest score gain.
4. Map each affected URL to its file or template in the repo before editing. Fix the template, not one page, when many URLs share it.
5. Keep each change small and explain it in the commit: what was wrong, the evidence, and the fix.
6. After the fixes deploy, run `page_check` on the changed URLs, or a new `start_audit`, and report the score change.

## Rules

- Without a paid plan, results are a teaser: the score and problem counts by area, without evidence or fixes. Say so and share `upgrade_url`; don't guess the fixes.
- Never promise rankings. Report what changed and what was fixed.
- Don't add `noindex`, remove pages or change redirects without the user's OK.
