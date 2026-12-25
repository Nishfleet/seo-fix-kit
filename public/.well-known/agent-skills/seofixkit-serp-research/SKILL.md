---
name: seofixkit-serp-research
description: >-
  Read Google's live results before deciding what to build, through SEO Fix Kit's
  hosted MCP (https://seofixkit.com/mcp): group keywords by the pages that rank for
  them so two pages never chase one search, pick free tools worth building by CPC,
  list the sites AI Overviews and ChatGPT cite, and lock each page's format before
  anyone writes it. Use for keyword clustering, cannibalization, "what tool should
  we build?", AI citation sources or "what format should this page be?".
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# SERP research

Google's top 10 shows what it wants for a search better than any guess. Each workflow below starts from the live results and ends in a file or a page in the user's repo.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. Call `list_sites` and use a verified site, then `list_audits` for its latest audit. If a tool returns `connect_url` or `upgrade_url`, give it to the user and stop until they're back.

SEO Fix Kit pays for the Google data on its side. Never ask the user for an API key or login for a keyword or search data provider.

## Tools

| Tool | Use |
| --- | --- |
| `serp_results` | Google's top 10 for one term: position, URL and title of each result, the site's own position, the domains an AI Overview cites, and features such as People Also Ask |
| `serp_insights` | The same for every tracked keyword with no new calls, including topic clusters (keywords sharing 3+ result URLs) and keywords where Google switches between two of the site's pages |
| `keyword_metrics` | Volume, CPC, difficulty, intent and `clickValue` (volume times CPC) for up to 100 keywords |
| `keyword_research` | `mode: "related"` or `"questions"` for more keywords around a seed |
| `content_brief` | What the ranking pages for a term have in common: sections, shared terms and typical length |
| `ai_visibility_explore` | Ask one buyer question of the AI engines that are on and get each answer with the pages it cites. Shows the cost first |
| `get_ai_cited_sources` | Third-party pages AI answers cite for a tracked site's questions, and whether the brand is already on them |
| `ai_mentions_lookup` | How AI Overviews or ChatGPT mention any brand or domain, and the sites they cite most. Shows the cost first |

## Before you start

- Ask for the market if it isn't obvious, and pass `country` on every call. Default to the site's own market.
- Count the new terms before calling `serp_results` or `keyword_metrics`, and tell the user how many paid calls that is. Repeats within the cache window are free. Stop and ask before going past 50 new `serp_results` calls in one run.
- Use `serp_insights` first for keywords the site already tracks: it costs nothing.
- Write every output under `seo/` in the repo so the next run can reuse it.

## Workflow A: group keywords by shared results

Output: `seo/keyword-clusters.json` and `seo/content-map.md`.

Words alone mislead. "invoice template" and "invoice generator" look alike but Google ranks downloads for one and tools for the other, so one page for both wins neither. "freelance billing app" and "invoicing software for freelancers" share no words but rank the same pages, so two pages for them compete with each other. Shared ranking URLs are how Google itself groups searches.

1. For tracked keywords, read the topic clusters from `serp_insights`. For new ones, run `serp_results` once per keyword.
2. Clean each URL before comparing: lowercase the host, drop `www.`, the query string, `#` fragments and a trailing `/`.
3. Get volumes with one `keyword_metrics` call and sort the keywords by volume, highest first.
4. Go down the list. Compare each keyword's top 10 only with the first (highest-volume) keyword of each existing group, never with other members, so groups can't drift from one intent into another:
   - 3 or more shared URLs: same group, one page.
   - Exactly 2: same group if both result pages are mostly the same kind of page (see the list below), otherwise a new group.
   - 0 or 1: start a new group with this keyword first.
5. Kinds of page, for the tie-break: tool (generator, calculator, checker, converter, maker, "free online"), list (title starts with a number, or says best, top, alternatives), docs (`/docs/`, `/help/`, `/api/`), forum (Reddit, Quora, Stack Overflow), product (home, pricing, features), and blog for the rest.
6. Write `seo/keyword-clusters.json`, one object per group: `head`, `keywords`, `total_volume`, `page_kind`, `shared_urls`, `target_path`, `existing_page`.
7. Match groups to the site's routes and sitemap. Two existing pages in one group: merge the weaker into the stronger with a 301. One page serving two groups: split it. `serp_insights` already flags keywords where Google swaps between two of the site's pages.
8. Write `seo/content-map.md` with one row per group: head keyword, keyword count, volume, page kind, target path, and action (create, merge into, split, keep).

Done when every keyword is in exactly one group and no two groups share a target path.

## Workflow B: free tools worth building

Output: `seo/tool-ideas.md`, and the top tool's route scaffolded once the user picks it.

High volume alone picks the wrong tools. A color picker or word counter gets huge traffic from people who want a three-second answer and will never buy. CPC shows which searches advertisers pay to reach, which is a good sign the searcher has a budget.

1. Run `keyword_metrics` on the candidate tool searches (from the user, `keyword_research`, or competitor tool pages).
2. Sort into build and skip:
   - CPC $3 or more and 300+ monthly searches: build candidate.
   - CPC under $0.50: skip, however big the volume.
   - CPC $0.50 to $3: build only if the tool's result feeds straight into what the product does (a fee calculator for an invoicing app). Otherwise skip.
   - Under 300 searches: skip unless CPC is $15 or more.
3. Run `serp_results` on each candidate. If fewer than 3 of the top 5 are working tools, make it a guide instead of a tool.
4. Rank by `clickValue` and write `seo/tool-ideas.md`: one block per tool with keyword, volume, CPC, `clickValue`, route, inputs, output, how the result carries into signup, and what the top 5 look like. List the skipped ones with the reason.
5. For the tool the user picks: server-render the heading and explainer, run the tool in the browser with no login, let the result carry into signup, add it to the sitemap and link it from a tools hub and 2 related pages.

## Workflow C: the sites AI answers lean on

Output: `seo/ai-citation-gaps.md`, with one next step per cited page.

AI answers quote a small set of pages. Getting onto those pages is usually faster than publishing a new one and waiting.

1. For each buyer search, read the AI Overview's cited domains from `serp_results`. No AI Overview means Google showed none there; write "none".
2. If the site is tracked for AI answers, read `get_ai_cited_sources`. Otherwise run 10-20 buyer questions ("best X for Y", "X alternatives", "X vs Y", "how to do Z") through `ai_visibility_explore`, after showing the user its cost estimate.
3. For a rival, `ai_mentions_lookup` (show the cost first) lists the sites AI answers cite when they mention it.
4. Give each cited page a next step:
   - A "best X" or alternatives list: pitch the editor a one-line entry with a screenshot.
   - Another product's docs: ship the integration or a matching docs page on the site.
   - A Reddit thread: see the `seofixkit-reddit-threads` skill.
   - A YouTube video: offer the creator a demo, or make a video for the same search.
   - A competitor's own page: build `/vs/<competitor>` and `/alternatives/<competitor>` pages.
   - The site's own page: keep its facts, prices and dates current.
5. Write `seo/ai-citation-gaps.md` as a table: question or search, engine, cited URL, kind, brand mentioned (yes or no), next step, status. Sort by how many questions cite each URL.

## Workflow D: lock the format before writing

Output: `seo/intent-locks/<slug>.md`, written before any draft. No lock file, no draft.

1. Run `serp_results` for the term (reuse Workflow A's results if they're fresh) and note the kind of page in the top 5 and the features shown.
2. Run `content_brief` for the same term to get the sections and typical length of the ranking pages.
3. Pick the format:
   - 3+ of the top 5 are tools: a tool page, tool first, copy no longer than the typical length and below the tool.
   - 3+ are lists: a list with at least as many entries as the typical one, comparison table first.
   - 3+ are docs: steps and code, no marketing intro.
   - 3+ are product or pricing pages: a landing page, not a blog post.
   - 3+ are forum threads or videos: a first-hand write-up with screenshots or a video.
   - Mixed: follow the format of positions 1-3.
4. Write `seo/intent-locks/<slug>.md`: the format, the evidence (for example "4 of 5 are calculators, about 350 words"), what the page must have (the People Also Ask questions as an FAQ, the inputs), what it must not have, and the features to aim for.

## Rules

- Run what the user asked for. Show results and recommendations before building pages or tools.
- Never claim a page will rank. Give volume, CPC and the current top 10.
- Never copy competitor text. Match the format and topics in the site's own words.
- Needs a paid plan. AI answer tools need Pro or Agency Workspace.

Workflow ideas adapted from the MIT-licensed SERP workflows skill in Illyism/seo-skills.
