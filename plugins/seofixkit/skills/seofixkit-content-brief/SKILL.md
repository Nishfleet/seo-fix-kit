---
name: seofixkit-content-brief
description: >-
  Write a content brief and score the draft before it ships, through SEO Fix Kit's
  hosted MCP (https://seofixkit.com/mcp): target and related keywords with volume,
  questions people ask, what ranking pages cover, then a draft check against
  competing pages. Use for content briefs, blog outlines or "what should this page
  say?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Content brief

A brief a writer can follow, and a check that the draft covers it.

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
| `keyword_research` | `mode: "related"` for the seed: volume, difficulty, CPC and intent |
| `serp_insights` | People also ask questions the ranking page doesn't answer, result features, topic clusters |
| `gsc_question_queries` | Questions the site already gets impressions for |
| `gsc_query` | Queries the existing page (if any) already ranks for |
| `check_draft` | Score a draft against up to 5 competing pages: missing terms and sections, headings, title width |

## Workflow

1. Agree the main keyword. Run `keyword_research` related mode, and pick 3-8 secondary keywords with the same intent.
2. Collect questions from `serp_insights` and `gsc_question_queries`.
3. Write the brief:
   - Title (under 60 characters, main keyword first) and meta description (135-155 characters).
   - H2/H3 outline, each heading answered in its first sentence.
   - Questions to answer, with the source of each.
   - Target length: roughly what the top competing pages run. Say it's a guide, not a rule.
   - 3-5 existing pages on the site that should link to the new one.
4. When the draft exists, run `check_draft` with the main keyword and 3-5 competing URLs. Fix the missing terms and sections that fit the page. Don't stuff keywords.

## Rules

- `keyword_research` uses one paid call per new seed. Say so before running it.
- Never copy competitor text. Cover the topics they cover, in the site's own words.
