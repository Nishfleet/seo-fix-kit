# AI visibility tracker

Weekly check of how answer engines answer your buyers' questions: whether they name the site, cite it, and which competitors and sources they name instead. Pro (`proof_monitoring`, 3 sites) and Agency Workspace (`agency_workspace`, 25 sites) only; founder sessions bypass the gate.

## How it works

- **Questions** (`shared/ai-visibility.js` `buildBuyerPrompts`): up to 20 per site, from the latest audit's keyword rows (imported CSV or Search Console once #458 is merged), page titles and H1s, the competitor benchmark, plus one branded question. Owners can edit them (max 25) and the competitor list (max 5).
- **Engines** (`worker/lib/ai-answer-engines.js`): ChatGPT (OpenAI Responses API + `web_search`), Claude (Messages API + `web_search`), Perplexity (Agent API + `web_search`), Gemini (Google Search grounding). All have live web search on, so answers and sources match what buyers see.
- **Runs** (`worker/lib/ai-visibility.js`): the 15-minute cron starts due runs, freezes the questions, brand, competitors and engines in `plan_json`, samples 64 answers per tick (claimed with a compare-and-set on the cursor so overlapping ticks never ask twice), then writes one summary per run: mention rate, citation rate, share of voice, average rank, per-engine and per-question grids, top cited sources and recommendations. Samples are kept 180 days; summaries stay for the trend.

## Switching it on

Pay-per-call APIs only, no subscriptions. Nothing runs and nothing is billed until a key is set, and only sites of owners with an active paid plan are ever sampled (Pro: 3 sites, Agency: 25; 25 questions per site; weekly; one manual re-check a day). Google AI Overviews need a SERP data provider and are left out for now. Each engine turns on independently:

| Engine | Secret | Default model (override) |
| --- | --- | --- |
| ChatGPT | `AI_VISIBILITY_OPENAI_API_KEY` | `gpt-5-mini` (`AI_VISIBILITY_OPENAI_MODEL`) |
| Claude | `AI_VISIBILITY_ANTHROPIC_API_KEY` | `claude-opus-5-5` (`AI_VISIBILITY_ANTHROPIC_MODEL`; `claude-haiku-5-5` is about 5x cheaper) |
| Perplexity | `AI_VISIBILITY_PERPLEXITY_API_KEY` | `perplexity/sonar` on the Agent API, `/v1/agent`, with web search forced (`AI_VISIBILITY_PERPLEXITY_MODEL`; a bare `sonar` is read as `perplexity/sonar`) |
| Gemini | `AI_VISIBILITY_GEMINI_API_KEY` | `gemini-2.5-flash` (`AI_VISIBILITY_GEMINI_MODEL`) |

```sh
npx cf secret put AI_VISIBILITY_OPENAI_API_KEY
```

## Cost per tracked site

20 questions, weekly (about 4.3 runs, 86 answers per engine per month), list prices on 2026-12-01, estimated in `PROVIDER_UNIT_COST_USD`:

| Engine | Per answer | Per site per month |
| --- | --- | --- |
| ChatGPT | ~$0.02 | ~$1.71 |
| Claude (Opus 5.5) | ~$0.05 | ~$4.29 |
| Perplexity | ~$0.008 | ~$0.69 |
| Gemini | ~$0.04 | ~$3.43 (first 1,500 grounded calls a day are free) |

All four LLM engines: about **$10 per site per month**. The page shows the live estimate for the engines that are on.

## AI follow-up searches (fan-out) on a report

`POST /api/reports/:id/fan-out` (`worker/routes/fan-out.js`) asks one engine, the cheapest configured in the order Perplexity, Gemini, ChatGPT, Claude, which narrower searches it would run to answer each of up to 5 pages' seed question. The seed is the page's busiest Search Console query, or its H1 when no query rows exist. Each search is then scored against the page's own words (`shared/aeo-signals.js` `parseFanOut`, `fanOutCoverage`), and the result becomes an AI Answer Readiness repair card.

- Paying owners only: an active Fix Pack (`paid_owners`) or a Pro or Agency Workspace entitlement. Unpaid owners see it locked and no engine is called.
- Each run costs at most 5 engine calls (about $0.04 on Perplexity). A report runs at most once every 7 days. The `report_fan_outs` row is claimed with a conditional upsert, so two clicks at once pay once. A failed run can be retried right away.
- The owner's email never goes to an engine. Account deletion removes the rows.

## Agent readiness (level 0 to 5)

Every audit now levels the site for AI agents, not just crawlers:

1. Reachable: answer and search bots are allowed and not blocked at the firewall.
2. Readable: text is in the HTML and no page sends more than 100,000 tokens of HTML.
3. Discoverable: a sitemap or a homepage `Link` header points agents at the pages.
4. Markdown: the homepage answers `Accept: text/markdown` with Markdown.
5. Actionable: stores publish `/.well-known/ucp` or WebMCP forms; SaaS sites publish an API catalog, MCP server card or agent card; content sites pass once 1 to 4 pass.

The audit fetches the homepage with `Accept: text/markdown`, reads the `Link` header, and probes `/.well-known/api-catalog` (RFC 9727), the MCP server card, the A2A agent card, agent skills, `ai-catalog.json`, OAuth discovery and UCP. A file counts only when it answers 200 with a JSON object, so single-page apps that answer every path with HTML don't pass. Each page records its HTML and Markdown token counts and any WebMCP `toolname` forms.

Repairs: heavy pages (warning), Markdown not served on pages over 5,000 tokens, no discovery path, search/cart/booking forms without WebMCP attributes, and stores with no UCP profile. The generated edge Worker and the WordPress plugin (1.2.0) now serve Markdown to agents that ask for it, add `Vary: Accept`, and send a `Link` header for the sitemap and llms.txt on the homepage.

Google-Agent, MistralAI-User and Meta-ExternalAgent are now recognised in log files and by the crawler beacon.

## Why bots came, and when they stop

Every crawler is tagged with its purpose: search engines, AI training (GPTBot, ClaudeBot, Meta-ExternalAgent, CCBot, Bytespider, Amazonbot), AI search index (OAI-SearchBot, PerplexityBot, Claude-SearchBot) or fetched for a person's question (ChatGPT-User, Claude-User, Perplexity-User, Google-Agent, MistralAI-User). The crawler snippet panel and the log upload both show visits by purpose, and list pages read only for training, which no AI answer can cite until an AI search crawler fetches them.

Log uploads read Apache and Nginx combined logs, Cloudflare Logpush JSON, Vercel log drain JSON, Fastly JSON, and CloudFront or IIS logs in the W3C format (with their `#Fields` line), plain or gzipped.

A daily job (`runSilentCrawlerAlerts`) checks each site with the snippet installed. When Googlebot, Bingbot or an AI answer crawler made at least 14 visits in the seven days before and none in the last two, paying owners get one email and a `crawlers.silent` webhook (also posted to Slack, Teams, Discord and Google Chat channels). The alert says whether other crawlers still arrive, which tells a blocked crawler apart from a removed snippet. It fires again only for a crawler that recovered and went quiet again. Columns: `crawler_beacons.silent_json` and `silent_checked_on` (migration 0138).

The real-visitor script also counts visits from AI browsers that name themselves in the user agent or client hints (Comet, ChatGPT Atlas, Genspark, Fellou) alongside visits from AI answers. Most AI browsers present a plain Chrome user agent, so this undercounts; referrers from perplexity.ai and chatgpt.com are still counted as before.
