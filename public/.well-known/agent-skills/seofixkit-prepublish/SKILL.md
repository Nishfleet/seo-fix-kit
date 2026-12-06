---
name: seofixkit-prepublish
description: >-
  Check a page before it goes live, through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): an unpublished draft's headings, title width and
  keyword placement against competing pages, then a real-browser check of the preview
  URL. Use before shipping a new page, post or template change.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Pre-publish check

Catch SEO problems before a page ships, not after Google sees it.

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
| `check_draft` | The draft HTML: word count, headings, title width in pixels, where the target term appears, and gaps against up to 5 competing pages |
| `page_check` | A public preview or staging URL in a real browser: score and every problem with a fix |

## Workflow

1. Get the draft HTML from the repo (the built page or the template's output) and the target search term.
2. Run `check_draft` with 3-5 competing URLs. Fix the title if it truncates, add a missing H1 or H2 sections, and cover the missing topics that fit.
3. If there's a public preview URL, run `page_check` on it. Fix critical problems before merging: noindex, wrong canonical, missing title, blocked resources.
4. Report what you changed and anything the user should decide, such as a slug.

## Rules

- Preview URLs are often noindexed on purpose. Don't flag that; check the production config instead.
- `check_draft` needs a paid plan. `page_check` without one returns problem counts only.
