---
name: seofixkit-ai-answers
description: >-
  Check whether AI answer engines (ChatGPT, Claude, Perplexity, Gemini, Google AI
  Overviews, Copilot) can read, trust and cite a site, through SEO Fix Kit's hosted
  MCP (https://seofixkit.com/mcp), then fix it in the codebase: AI crawler access,
  answer-first content, facts and sources, llms.txt, agent readiness. Use for GEO,
  AEO or "why doesn't ChatGPT mention us?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# AI answer readiness

Make the site easy for AI answer engines to crawl, quote and cite.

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
| `start_audit`, `get_audit` | Crawl the site in a real browser |
| `get_audit_issues` | Filter to the AI answer readiness and agent readiness problems |
| `serp_insights` | Which tracked keywords show an AI Overview and whether the site is cited |
| `bing_ai_citations` | Copilot citations from an exported Bing AI Performance CSV |
| `ask_audit` | Ask which AI readiness fix matters most for this site |

## Workflow

1. Run an audit, then read `get_audit_issues`. Group the AI findings into four kinds:
   - **Access:** robots.txt or the firewall blocking AI crawlers, content that only exists in JavaScript.
   - **Answers:** headings that aren't answered in the first sentence, missing facts and numbers, no sources.
   - **Trust:** missing authors and dates, stale pages, contradicting prices.
   - **Agent readiness:** discovery files, Markdown delivery, forms agents can use.
2. Fix access first. Nothing else matters if the crawlers can't read the page. Keep training bots and search or answer bots as separate robots.txt rules, and ask the user which ones to allow.
3. Rewrite the weakest sections: answer the heading in the first sentence, keep each section self-contained at 120-180 words, and add numbers and a source.
4. Check `serp_insights` for keywords where an AI Overview shows and the site isn't cited. Those pages come first.
5. Re-run the audit after deploy and report what changed.

## Rules

- Never promise citations. AI answers change daily. Report the fixes and the crawler access you confirmed.
- Don't block or allow AI crawlers without the user's say-so. It's a business decision.
