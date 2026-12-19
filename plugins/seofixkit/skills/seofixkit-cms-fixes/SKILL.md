---
name: seofixkit-cms-fixes
description: >-
  Apply SEO fixes straight to a connected CMS (WordPress, Shopify, Webflow,
  Ghost, Contentful, Sanity, Wix, HubSpot) through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): preview each change, apply only what the owner
  approves, check it went live and roll back if needed. Also traces
  and sets redirects. Use when the site is
  not in a code repo, or when asked to fix titles, meta, alt text or schema in
  the CMS.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.1.0
---

# Fix SEO in the CMS

Write the audit's fixes into the site's CMS, with a preview first and an undo after.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. The CMS must be connected once in the report (Fix in your CMS). If `get_cms_fixes` shows no connections, ask the owner to connect it there and stop until they're back.

## Tools

| Tool | Use |
| --- | --- |
| `list_audits` | Find the latest audit of the site |
| `get_cms_fixes` | Connections, fixes ready to apply (candidates) and past changes with their results |
| `get_cms_fix_preview` | Before and after for each field, nothing written |
| `apply_cms_fixes` | Write the approved fixes; old values are saved for undo |
| `verify_cms_fix` | Check the live pages and start a rerun audit |
| `rollback_cms_fix` | Put the old values back |
| `get_redirect_trace` | Follow one URL's redirects hop by hop: codes, final URL, loops and chains |
| `list_redirects` | Redirected pages, chains, 302s, links to redirects and the migration map from an audit |
| `get_redirect_preview` | What a redirect from one path to another would change, nothing written |
| `set_redirect` | Create or update one redirect in the CMS after the owner approves |

## Workflow

1. Call `get_cms_fixes` for the latest audit and pick the connection for this site.
2. Call `get_cms_fix_preview` with that `connection_id`. Show the owner a short table: page, field, before, after. Group by kind (titles, descriptions, alt text, schema).
3. Ask which to apply. Pass only those ops to `apply_cms_fixes`, with each of those preview rows as `{ pageUrl, key, before }` in `expected_before` and `confirm: true`.
4. A few minutes later, call `verify_cms_fix`. When the rerun finishes, `get_cms_fixes` shows which issues are fixed.
5. If the owner doesn't like a change, call `rollback_cms_fix` with its `application_id`.

## Redirects

1. Call `list_redirects` for the audit. Fix chains first (point the old URL straight at the final one), then 302s that should be 301s, then internal links that hit a redirect (update the link, not the redirect). For a site move, pass `compare_audit_id` with the old site's audit to get the migration map.
2. Check any single URL with `get_redirect_trace` before and after a change.
3. Call `get_redirect_preview` with `connection_id`, `from` and `to`. Show the owner the before and after.
4. On their OK, call `set_redirect` with the preview's before value as `expected_before` and `confirm: true`. It is undone like any CMS fix, with `rollback_cms_fix`.

## Rules

- Never apply without the owner's explicit OK on the preview. Never set `confirm` on your own.
- Keep batches small (up to 100 fields) and say what each batch changes.
- If the apply stops because a field changed since the preview, preview again and show the new before value.
- Without a paid plan for the report there are no candidates; share `upgrade_url` and stop.
