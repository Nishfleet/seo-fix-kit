---
name: seofixkit-international
description: >-
  Check a multilingual or multi-country site, through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): hreflang return links, codes and x-default, language
  mismatches, locale redirects and translated sitemaps, fixed in the codebase. Use for
  international SEO, hreflang errors or new language launches.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# International SEO

Make each language and country version findable by the right searchers.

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
| `start_audit`, `get_audit_issues` | Hreflang, language and locale problems with affected URLs |
| `page_check` | One localized page in a real browser |
| `gsc_query` | Clicks by `country` to see which versions reach which markets |

## Workflow

1. Run an audit that includes each language version, and filter `get_audit_issues` to hreflang and language findings.
2. Fix them in the template or the i18n config, not page by page:
   - every alternate links back
   - valid language and region codes
   - an x-default
   - alternates point at indexable, canonical URLs
   - the `lang` attribute matches the text
3. Check for IP or Accept-Language redirects that hide versions from Googlebot. Suggest a banner instead.
4. Use `gsc_query` with dimension `country` to confirm each version gets impressions where expected.

## Rules

- Don't machine-translate pages without the user's OK.
- Keep one canonical per language version. Never canonicalize translations to the English page.
