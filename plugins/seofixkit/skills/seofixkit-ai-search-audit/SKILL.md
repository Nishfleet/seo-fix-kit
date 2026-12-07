---
name: seofixkit-ai-search-audit
description: >-
  Free one-off audit of how AI answers (ChatGPT, Claude, Perplexity, Gemini, Google
  AI) treat a brand, run with the assistant's own web search and no account: 20
  buyer questions, who gets recommended and in what order, which pages the answers
  lean on, how many of them mention the brand versus each rival, what blocks the
  site, and a 30-day plan. Use for "audit yourbrand.com", GEO, AEO or "why doesn't
  ChatGPT recommend us?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# AI search audit

One pass, about 5 to 10 minutes, no sign-up. It needs web search turned on. The user types `audit yourbrand.com`.

## 1. Learn the brand (2 to 3 searches)

Read the homepage and one product or pricing page. Write down, in one line each: what it sells, who buys it, where it sells (country or city), and 3 to 5 rivals that buyers compare it with. If the user named rivals, use theirs.

## 2. Write 20 buyer questions

Questions a buyer types before they know the brand. Mix them:

- 8 "best" and shortlist questions: "best payroll software for a 10-person team in the UK".
- 5 problem questions: "how do I stop payroll mistakes when staff change hours?".
- 4 comparison questions without the brand: "Gusto vs Rippling for small teams".
- 3 brand questions: "is yourbrand any good?", "yourbrand pricing", "yourbrand alternatives".

## 3. Ask them and record the answers

Answer each question as you normally would, with web search on. For every answer record:

| Field | What to write |
| --- | --- |
| Named | Is the brand named? yes or no |
| Position | Its place among the brands named, 1 is first, blank if not named |
| Brands named | Every brand, in order |
| Sources | Every URL the answer used |
| Searches | The searches you ran to answer, including brand names you added yourself |

Run the 8 best and shortlist questions a second and third time. Answers change between runs, so report the brand's rate over all runs, not one answer.

If you are Claude, say so in the report: Claude often answers from memory. Give the user a paste pack (the 20 questions as a numbered list) to run in ChatGPT and Google AI Mode themselves.

## 4. Count the corroboration

Group the sources by page. For each page note whether it mentions the brand and each rival. Sort by how many answers used it. Brands named on more of the pages AI leans on get named far more often, so this table is the main lever:

| Page | Used in answers | Mentions brand | Mentions each rival |
| --- | --- | --- | --- |

## 5. Check the site

- `https://yourbrand.com/robots.txt`: are GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended and Bingbot allowed? A block on a search bot (OAI-SearchBot, Claude-SearchBot, PerplexityBot, Bingbot) keeps the site out of answers. A block on GPTBot or ClaudeBot does not affect answers. Google-Extended leaves Google Search and AI Overviews alone, but it does decide whether Gemini apps can ground answers on the page. Blocking ChatGPT-User only stops live page fetches when a user asks ChatGPT about a specific URL.
- The top 3 pages answers should use: do the first 60 words say plainly what it is, who it's for and what it costs? Is the text in the HTML, not only drawn by JavaScript?
- `https://yourbrand.com/llms.txt`: if it exists, is it filled in, with no placeholders or dead links?
- Any broken links or out-of-date claims (a "coming soon" product that is live) on the pages answers cite.

## 6. Write the report

One page, plain words:

1. The score: named in X of Y answers, first in Z. One line per engine you could check.
2. Who wins instead, with how often each rival is named.
3. The 10 pages that matter most (from step 4), marked "mentions you" or "doesn't".
4. What blocks the site (step 5), each with the fix.
5. A 30-day plan, one line a week: week 1 fix the site, weeks 2 and 3 get onto the 3 most-used pages that don't mention the brand (how to pitch each), week 4 rerun this audit.

Keep it honest. If the sample is small, say so.

## Track it every week (optional)

This audit is one moment. To track named and cited rates every week across ChatGPT, Claude, Perplexity, Gemini, Grok, Copilot and Google AI Overviews, with history and alerts when a citation is lost, connect SEO Fix Kit's MCP:

- Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then `/mcp` and Authenticate.
- Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`

| Tool | Use |
| --- | --- |
| `page_check` | Check one page for AI crawler access, answer-first text and markup |
| `ai_visibility_explore` | Ask one buyer question across chosen engines now, with the cost shown first |
| `track_ai_visibility` | Track the brand weekly: questions, rivals and engines (Pro and Agency) |
| `get_ai_visibility_trend` | Named and cited rates over time, per engine |
