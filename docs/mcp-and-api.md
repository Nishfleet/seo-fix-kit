# MCP server and API

SEO Fix Kit runs the same page check and site audit from Claude Code, Cursor, any
MCP client, or your own scripts.

## Keys and what you get

Create an API key in the app (Developer API), or with `POST /api/developer/tokens`
while signed in. Send it as `Authorization: Bearer sfk_live_...`.

| Caller | Page check | Audit results |
| --- | --- | --- |
| Key, no paid plan | Teaser, per-network limits | Teaser: score and problem counts by area and severity, `upgrade_url` |
| Key on Pro or Agency Workspace | Every problem with evidence and fix, 60 an hour and 500 a day per key | Full issues and report |

A Fix Pack unlocks the full results of the one report it was bought for. Teaser
responses carry `"teaser": true` and `"code": "PLAN_REQUIRED"`. Repair queue and
repair action endpoints return `402` without a paid plan.

## MCP

The server is at `https://seofixkit.com/mcp` (streamable HTTP, stateless). It signs
you in with OAuth in the browser, so there is no key to copy and no Google Cloud setup.

Claude Code:

```sh
claude mcp add --transport http seofixkit https://seofixkit.com/mcp
```

Then run `/mcp`, pick `seofixkit` and choose Authenticate. Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }
```

Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`. Clients without
OAuth can still send `Authorization: Bearer sfk_live_...`.

Every tool is listed by default. Agents pick tools more accurately from a shorter list, and some
clients cap how many they load, so you can connect to only the toolsets you need:
`https://seofixkit.com/mcp?toolsets=core` gives audits, fixes and sites (24 tools). Add any of
`search_console`, `rankings`, `content`, `links`, `ai`, `local`, `ads` and `agency`, comma separated,
for example `?toolsets=core,search_console`. `core` always comes along; `all`, an empty value or only
unknown names list every tool. The sets are in `worker/lib/mcp-toolsets.js`, and a test fails when a new
tool has no set.

Install the matching skill, which teaches the agent the Search Console workflows:

```sh
npx skills add seofixkit.com
```

It is served from `/.well-known/agent-skills/index.json`. `npx skills add Nishfleet/seo-fix-kit` installs the same 19 skills from GitHub,
which is the form skills.sh counts installs by. The repo's own `verify` skill is marked internal, so it is left out.

To run SEO on a schedule, `seofixkit-seo-loop` ships templates in its `templates/` folder: a daily GitHub Action
that drafts safe fixes into one rolling pull request, a read-only weekly scoreboard, and cron lines for
`claude -p` and `codex exec`. Each sends a read-only API key as a bearer token (writes answer 403 `READ_ONLY_KEY`), allows
only named read tools, and denies `apply_cms_fixes` and `rollback_cms_fix`, so a person still publishes. The daily
Action pushes and opens its pull request as the Claude GitHub App (install it on the repo), not with `GITHUB_TOKEN`,
so the site's CI and preview deploys run on that pull request.

| Tool | Does |
| --- | --- |
| `page_check` | Checks one public page in a real browser |
| `check_draft` | Checks an unpublished draft (HTML): length, headings, title width, search-term placement, and a score against up to 5 competing pages (paid) |
| `ask_audit` | Answers a plain-language question about one audit from its findings (paid, $0.05 from the allowance) |
| `start_audit` | Queues a multi-page audit of a verified site |
| `list_audits` | Lists your recent audits |
| `get_audit` | Returns one audit's status |
| `get_audit_issues` | Returns a finished audit's problems |
| `get_audit_report` | Returns a finished audit's report |
| `compare_reports` | Lists a site's other kept reports, or what was fixed, what is new and how the score moved between two of them (`GET /v1/audits/{id}/compare?with=`) |
| `get_paid_ads_audit` | Paid ads checks, keyword plan, negative keywords and an ad draft |
| `competitor_ads` | Who runs Google ads on your keywords, a rival's ad copy over time and its Ads Transparency ads (Transparency lookup is pay per call, cached 7 days) |
| `write_ad_copy` | AI-written responsive search ads from the landing page (paid, $0.15 from the allowance) |
| `apply_ads_changes` | Make the changes the owner approved (negatives, paused keywords, budget moves) in Google Ads or Microsoft Advertising |
| `publish_ad_draft` | Add an approved responsive search ad to an existing ad group, paused |
| `domain_links` | Authority, referring domains and link gap |
| `link_opportunities` | Ranked sites to ask for a link, joined from every link signal (see below) |
| `get_data_asset_ideas` | Ranked ideas for original data pages that earn links (stats pages, price indexes, benchmarks, calculators, maps, datasets, surveys), built from the site's own crawl, Search Console and competitor data; earned links only |
| `list_post_stacks`, `create_post_stack`, `record_post`, `check_posts`, `publish_post` | Per-keyword posts for your own channels, with live and Google tracking ([post-stack.md](post-stack.md)) |
| `record_outreach` | Marks a prospect contacted, replied, won, lost or skipped |
| `do_not_contact` | Lists, checks, adds to or removes from the account-wide outreach do-not-contact list |
| `serp_insights` | Result features, unanswered People also ask questions, wrong pages, share of voice, found competitors, groups, clusters, rank drops and turbulence, all from saved Google results |
| `get_keyword_trends` | Month-by-month search interest (0-100), volume and your average position for up to 5 tracked keywords, with year-on-year change and busiest month, from stored monthly volumes |
| `serp_settings` | Group a tracked keyword or set the rank drop alert threshold |
| `tag_keywords` | Add or remove a group on many tracked keywords at once, keeping their other groups |
| `list_tag_rules` | The site's automatic group rules (keyword contains, pattern, ranking page path, position band, monthly searches), with how many keywords each covers now |
| `set_tag_rule` | Add or delete an automatic group rule; rules apply when groups are read, so they stay current |
| `content_brief` | Reads the pages ranking for a search term and returns the terms, sections and length to match (one paid results call per new term, reused for 7 days). `save_draft` keeps the draft on the brief; the draft it replaces goes into the brief's history by the same rule as `POST /v1/content-briefs/{id}/draft`, or always with `keep_previous` |
| `get_content_score` | Scores a draft out of 100 against a brief, with no data calls |
| `get_brief_draft` | Reads a brief's saved draft and up to 20 earlier versions (each writer's newest stays), or one version's text |
| `restore_brief_draft` | Brings an earlier version of a brief's draft back, keeping the current one (write tool) |
| `get_rank_positions` | Latest position to 100 per tracked keyword, depth checked, change and 14 checks of history |
| `set_daily_rank_checks` | Turn daily top-30 rank checks with drop alerts on or off (Pro, Agency) |
| `get_link_alerts` | Read lost and new link alert settings, including the new-link scope |
| `set_link_alerts` | Set new-link alerts to strong sites or every new site, and turn link emails on or off |
| `set_rank_devices` | Track Google positions on desktop, mobile or both (half the keywords on each when both) |
| `get_content_inventory` | Monthly 0-100 content grades for the site's busiest Search Console pages, with last month's grade and drops |
| `set_rank_engines` | Also track Bing and/or Yahoo top-10 positions for the tracked keywords (queued after each audit, from the data allowance) |
| `set_tracked_keywords` | Add or remove keywords on the site's saved tracked list (checked on every audit, scheduled ones included) |
| `keyword_research` | Related keywords for a seed, or what any domain ranks for with the gap to yours (pay per call, cached) |
| `backlink_history` | Backlink summary and 12 months of new and lost referring domains for any domain (pay per call, cached) |
| `keyword_gap` | Merged top-20 keyword gap against up to 5 competitors, branded terms removed, grouped by intent (pay per call, cached) |
| `find_competitors` | Domains that recur in the site's Google results, from stored results first (free), else one paid lookup |
| `keyword_metrics` | Volume, CPC, difficulty, intent and click value for up to 100 keywords (pay per call, cached) |
| `serp_results` | Google's top 10 for one term now, with the site's position and AI Overview sources (pay per call, cached) |
| `competitor_playbook` | The competitor playbook from a Top Pages CSV, or the stored one (no data calls) |
| `import_rank_history` | Bring past positions in from another rank tracker's CSV export |
| `gsc_list_properties` | Search Console properties in your connected Google account |
| `gsc_opportunities` | Striking distance, CTR leaks, breakouts, comparison and question searches, cannibalization, vanished and unindexed pages, sitemap errors |
| `gsc_comparison_queries` | vs, alternatives and switch-from searches, with update-or-create advice |
| `gsc_question_queries` | Question searches with few clicks, and the heading to add |
| `gsc_query` | Raw Search Analytics rows, any dimensions, up to 5,000 rows a call |
| `gsc_inspect_url` | URL Inspection for up to 25 URLs |
| `gsc_list_sitemaps` | Sitemaps with submitted and indexed counts |
| `gsc_submit_sitemap` | Submit a sitemap to Google. Answers 409 `GOOGLE_SITEMAP_SCOPE` until the owner sets `GOOGLE_SITEMAP_SCOPE_READY=true` ([google-connect.md](google-connect.md#optional-sitemap-submits)), then needs the customer's optional sitemap permission |
| `bing_list_sites` | Verified sites in your connected Bing Webmaster Tools |
| `bing_queries` / `bing_pages` | Bing queries or pages with clicks, impressions, CTR and position for 7d, 28d, 90d or 6m |
| `bing_traffic` | Daily Bing clicks and impressions |
| `bing_crawl_issues` | Pages Bing couldn't crawl or index, by type, worst first, plus index size |
| `bing_inspect_url` | Bing's record of one URL: status, last crawl, discovery, links |
| `bing_list_sitemaps` / `bing_submit_sitemap` | Sitemaps Bing knows; submit one |
| `bing_submit_urls` | Ask Bing to crawl up to 100 URLs now, within the site's daily quota |
| `bing_ai_citations` | Read a Bing AI Performance CSV export (the API has no AI citations data) |
| `gsc_ai_performance` | Search Console generative AI history (pulled daily from the API for connected sites, or imported) and Bing AI Performance history: daily impressions or citations, monthly totals, top pages and countries |
| `import_ai_performance` | Import a Search Console generative AI export (CSV, Excel or zip) or a Bing AI Performance CSV into that history |
| `clear_ai_performance` | Clear a site's imported AI search history, or one date range of it, to undo a wrong import |
| `get_ai_crawlers` | AI and search crawler visits from the site's beacon, and crawls per visit for each AI engine |
| `get_agent_desk` | Questions AI agents asked the site's hosted agent desk, which ones no page answers, and its endpoints |
| `get_ai_referrals` | GA4 visits from AI assistants, key events per session against organic, and Google pages with no AI visits |
| `get_clarity_insights` | Daily Microsoft Clarity snapshots: sessions, AI-referred sessions by engine, and pages with rage clicks, dead clicks, quick backs or script errors |
| `get_ai_visibility` | Tracked sites' AI answer visibility, or one site's questions, answers, sources and lost citations with win-back drafts (no engine calls) |
| `get_ai_visibility_trend` | Mention, citation and share-of-voice trend per check, with model changes and the daily top-question strip |
| `get_ai_visibility_ideas` | Buyer questions the site isn't tracking yet, from Search Console, People also ask and fan-out |
| `get_ai_follow_up_questions` | Questions AI engines suggested next with their answers (Perplexity related questions, People also ask in AI Mode, Brave FAQ), counted per site (`GET /v1/ai-visibility/sites/{id}/follow-ups`) |
| `track_ai_follow_up_question` | Adds one suggested follow-up to the site's tracked questions, within the 25-question limit (`POST /v1/ai-visibility/sites/{id}/follow-ups/track`) |
| `get_ai_visibility_topics` | Per topic, Google rankings next to how often AI answers name the site |
| `get_ai_consensus_check` | The site's own claims, which ones outside sources back up, and 3-5 sites to pitch for each claim only the site makes (`GET /v1/ai-visibility/sites/{id}/consensus`) |
| `get_ai_sentiment` | Tone per engine, opinions by aspect for the brand and each rival, and what drives negative opinions (`GET /v1/ai-visibility/sites/{id}/sentiment`) |
| `get_ai_cited_sources` | Sites the answers cite, cheapest per citation first: answers, questions and engines per site, whether it names you, sells-posts signals, cost tier with basis, and citations per $100 (`GET /v1/ai-visibility/sites/{id}/cited-sources`) |
| `untrack_ai_visibility` | Stops tracking a site and deletes its AI answer history (needs `confirm: true`) |
| `run_ai_visibility` | Checks a tracked site in AI answers now, once per 24 hours, included in the plan (needs `confirm: true`) |
| `get_ai_fix_verdict` | Before-and-after verdict for recent fixes, fix PRs and notes (or one day): named and cited change with a 95% interval, and other changes in the window |
| `ai_visibility_explore` | Ask chosen AI engines one question; returns the cost estimate first and answers once called with `confirm: true` (Pro 20, Agency 60 answers a day) |
| `list_site_notes` | Dated notes for a site: Google updates, audits, applied fixes, fix PRs, Fix Packs and your own notes |
| `add_site_note` | Adds your own dated note to a site ("Launched the new homepage") |
| `delete_site_note` | Deletes one of your own notes |
| `remove_site` | Removes a site and stops its scheduled work (needs `confirm_host` set to the domain the owner confirmed) |

Each tool returns the JSON of the matching API endpoint below. The `gsc_*` tools need
Search Console connected under Sites (read-only Google sign-in) and a Fix Pack, Pro or
Agency Workspace; otherwise they return `connect_url` or `upgrade_url`. Limits per
account: 300 Search Analytics queries an hour, 500 URL inspections and 40
`gsc_opportunities` runs a day.

How sign-in works: `/mcp` answers 401 with `WWW-Authenticate` pointing at
`/.well-known/oauth-protected-resource`; the client registers itself at `/oauth/register`
(RFC 7591), sends the user to `/oauth/authorize` with PKCE, and swaps the code at
`/oauth/token` for an API key labelled after the client. It shows under Developer API
and can be revoked there. Signing in again from the same app replaces its key.

## HTTP API

Every successful data answer, over the API and from MCP tools, carries a `coverage` block: `sources`, `dateRange`, `rows` (`returned`, plus `cap` and `capped` when a row limit applies), `sampled`, `missing` (Google or Bing connections the answer needs that are not connected or need reconnecting), `staleDays` when the newest data is over a week old, and `note`, one sentence to quote alongside the numbers. The MCP instructions ask agents to quote it. Actions (submits, applies, deletes) don't carry one. Rules live in `shared/answer-coverage.js`.

```sh
curl -X POST https://seofixkit.com/v1/page-check \
  -H "Authorization: Bearer $SEOFIXKIT_API_KEY" -H "content-type: application/json" \
  -d '{"url":"https://example.com/"}'

curl -X POST https://seofixkit.com/v1/audits \
  -H "Authorization: Bearer $SEOFIXKIT_API_KEY" -H "content-type: application/json" \
  -d '{"url":"https://example.com/","max_pages":50}'

curl https://seofixkit.com/v1/audits/$AUDIT_ID -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
curl https://seofixkit.com/v1/audits/$AUDIT_ID/issues -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
curl https://seofixkit.com/v1/audits/$AUDIT_ID/paid-ads -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
curl -X POST https://seofixkit.com/v1/audits/$AUDIT_ID/ads-changes \
  -H "Authorization: Bearer $SEOFIXKIT_API_KEY" -H "content-type: application/json" \
  -d '{"change_ids":["negative:phrase:jobs"],"confirm":true}'

curl "https://seofixkit.com/v1/search-console/opportunities?site=example.com" -H "Authorization: Bearer $SEOFIXKIT_API_KEY"
curl -X POST https://seofixkit.com/v1/search-console/query \
  -H "Authorization: Bearer $SEOFIXKIT_API_KEY" -H "content-type: application/json" \
  -d '{"site":"sc-domain:example.com","period":"28d","dimensions":["query","page"],"limit":500}'
```

Search Console endpoints: `GET /v1/search-console/properties`, `GET /v1/search-console/opportunities?site=`,
`GET /v1/search-console/intent?kind=comparison|question&site=`, `POST /v1/search-console/query`,
`POST /v1/search-console/inspect` (`{"urls": [...]}`) and `GET /v1/search-console/sitemaps?site=`.
The query endpoint takes `searchType` `web`, `image`, `video`, `news`, `discover`, `googleNews` or
`webMultimodal` (Google Lens, Circle to Search and image uploads, which carry no query text), and the
`brandedClassification` dimension to split branded from non-branded searches.

Chart notes: `GET /v1/sites/{host}/notes?from=2026-01-01&to=2026-12-31`,
`POST /v1/sites/{host}/notes` (`{"day":"2026-11-30","text":"Launched the new homepage"}`) and
`DELETE /v1/sites/{host}/notes/{note_id}`. Each note has `kind` (`google`, `audit`, `fix`, `pr`,
`fixpack` or `note`), `day`, `text` and, where there is one, a source `url`. Google updates
come from a dated list checked against Google's Search Status Dashboard and refreshed weekly.
Only `note` rows can be deleted.

Add `"extraction_rules": ["Price | .price", "GA ID | /G-[A-Z0-9]+/"]` to pull your own
fields from every page (CSS selector, optional `@attribute`, or `/regex/`); results come
back in the report's `custom_extraction`. `start_audit` takes the same list.

Add `"crawl_settings"` to control the crawl: `include` and `exclude` path patterns
(`"/blog/*"`, or plain text matched anywhere in the path), `stripParams` (`none`, `all`,
or `listed` with `paramNames`), `userAgent` (`seofixkit`, `googlebot-smartphone`,
`googlebot-desktop`, `bingbot`, `chrome`), `urlList` (audit exactly these URLs; set
`followLinks: true` to crawl their links too), and `auth` (`{"username","password"}` for
a staging site behind HTTP basic auth, encrypted at rest and sent only to that site's
origin). Scheduled re-audits reuse the last settings for the same site.

`GET /v1/audits/{audit_id}/link-opportunities` and `PUT /v1/audits/{audit_id}/outreach`
(`{"domain":"blog.com","status":"won","linkUrl":"https://blog.com/post"}`) back the
link tools. See [link-engine.md](link-engine.md).

`GET /v1/audits/{audit_id}/data-assets` backs `get_data_asset_ideas`: each idea names the own data that feeds it
(product prices, job postings, recipes, events, places, Search Console queries that ask for numbers, keyword volumes),
the demand behind it, competitor pages on the same idea that earn links, who would link and an outline.

To check every pull request's preview deploy for new SEO problems, use the GitHub Action in
[github-action.md](github-action.md).

Add sites with `POST /v1/projects` (`{"host":"example.com"}`) or many at once with
`POST /v1/projects/bulk` (`{"hosts":["example.com","client.com"]}`, or `{"text":"..."}`
with one domain or URL per line, up to 200). Each row comes back as `added`, `existing`,
`duplicate`, `invalid` or `over_limit` with a `reason`, plus the new site's verification
steps under `project.verification`. Sites past your plan's limit are not added; the
`limit` field shows how many fit. A single `POST /v1/projects` past the limit answers 402
with `code: "SITE_LIMIT"`. The same list can be pasted or uploaded as a CSV on
the Sites page. `DELETE /v1/projects/{id}` removes a site the same way as Remove in the app:
its weekly checks, rank checks and AI visibility runs stop and its place in the limit is freed.
Add `?confirm_host=example.com` to remove it only when the id belongs to that domain.

`GET /v1/audits/{id}/compare` lists the site's other kept reports; add `?with=<report id>` for
the delta between the two (fixed, new and score change, with ignored issues left out), as in the
app's Compare. It needs a paid plan.

Content briefs back the live content editor, the WordPress block editor sidebar and the
Google Docs add-on: `POST /v1/content-briefs` (`{"keyword":"trail running shoes","site":"example.com"}`,
optional `country`, `competitorUrls` (up to 5) and a draft as `title` + `html` or Markdown to
score at once), `GET /v1/content-briefs` (with `status`, `score` and `shared`),
`GET /v1/content-briefs/{brief_id}` (with `draft`), `POST /v1/content-briefs/{brief_id}/draft`
(save a draft and/or `status`: planned, writing, done) and
`POST /v1/content-briefs/{brief_id}/score` (`{"title":"...","html":"..."}`). See
[content-editor.md](content-editor.md).

Then manage each site with `GET /v1/sites/{host}/settings` and
`PATCH /v1/sites/{host}/settings`. The read returns verification status, the weekly
check (on or off, every 7, 14 or 30 days, pages per crawl, next and last run), uptime,
domain and certificate expiry, page segments and how many weekly checks the plan has left.
The update takes only what changes:
`{"weekly_check":{"enabled":true,"interval_days":7,"max_pages":100}}` turns the weekly
check and its uptime checks on, `{"weekly_check":{"enabled":false}}` pauses them, and
`{"segments":[...]}` replaces the page segments. A full plan answers 429 with
`MONITORING_ENTITLEMENT_LIMIT`. Unverified sites get a Quick check of up to 10 pages.
The MCP tools `list_sites`, `get_site_settings` and `update_site_settings` do the same.

`GET /v1/audits/{audit_id}/serp-insights` and `PUT /v1/audits/{audit_id}/serp-insights`
(`{"keyword":"crm pricing","tags":["pricing"]}` or `{"dropBy":5}`) back the results
tools. See [serp-insights.md](serp-insights.md). `POST /v1/audits/{audit_id}/rank-history`
(`{"csv":"…"}`) imports past positions from another rank tracker's export; see
[rank-tracking.md](rank-tracking.md#bring-your-history).

`GET /v1/audits/{audit_id}/keyword-trends?keywords=a,b&years=2` returns long-run keyword trends.
See [keyword-volumes.md](keyword-volumes.md#long-run-trends).

Audits need a site verified in your account. Poll `GET /v1/audits/{audit_id}` until
`status` is `complete`, or subscribe to the `audit.completed` webhook. Webhook deliveries are kept
30 days once delivered or failed, and a removed webhook's deliveries are deleted after a day. Every endpoint is in the
OpenAPI 3.1 spec at `/openapi.json` (source: `shared/openapi.js`) and on `/docs/api`. The
JavaScript and Python SDKs in `integrations/sdk-js` and `integrations/sdk-python` are generated
from it with `npm run sdk`; a test fails if they fall behind the spec. Publishing them to npm
(`@seofixkit/sdk`) and PyPI (`seofixkit`) needs the owner's accounts.

## Command line (`npx seofixkit`)

A thin CLI over the JavaScript SDK (`integrations/cli`; see its README). Commands:

- `audit <url>` waits for the audit and exits 1 on problems at `--fail-on` or worse.
- `ai-visibility [site]` shows the latest check.
- `ai-gate --site <host>` is a CI gate on AI visibility: named and cited floors, citations lost beyond noise, and drops larger than the margin of error. It writes a table to the GitHub job summary.
- `commands` and `call <operationId>` reach every API operation.

Every command takes `--json`. `--mock` (or `SEOFIXKIT_MOCK=1`) answers from built-in sample data with no key, no network and no cost. Exit codes: 0 passed, 1 a gate failed, 2 a usage or API error.

Publishing is an owner step. Add an `NPM_TOKEN` secret to a GitHub environment named `npm`, then run the "Publish npm packages" workflow, first for `sdk` and then for `cli`.

## How agents find us

Our own site passes the agent checks we sell:

- `/.well-known/api-catalog` (RFC 9727) points at `/openapi.json`, `/docs/api` and the MCP server card.
- `/.well-known/agents.json` lists the MCP server, the agent desk (A2A), `/ask` and the REST API.
- `/.well-known/agent-card.json` (also `/.well-known/agent.json`) and `/a2a` are our own agent desk, and `/ask?query=` answers NLWeb-style. They answer from the help center, `llms.txt` and the live plan prices, never from guesses. Questions are logged under `seofixkit.com` like a customer's desk, with the same hourly cap.
- Every HTML response carries `Link: </llms.txt>; rel="describedby"`, and the homepage also has the `<link>` tag.
- Every MCP tool has to score at least 5 of 6 on our own tool grade, with an average of at least 5.8. `test/agent-tool-quality.test.mjs` enforces this, so new tools need "Use it when…", "Returns…" and an example.

## Directory listings

The server is listed in the official MCP Registry as `io.github.Nishfleet/seo-fix-kit`,
from `server.json` at the repo root. Pushing a change to
`server.json` on `main`, or running the **Publish to MCP Registry** workflow by hand,
publishes that version through GitHub OIDC with no stored secret. The registry rejects a
version it already holds, so the run fails if the version was not bumped. Keep
`server.json`'s `version` equal to `VERSION` in `shared/audit-basics.js`; a test checks
this. `/.well-known/mcp/server-card.json` is built from the live tool list for Smithery
and other directories.

Every tool carries `annotations` with a `title` and all four hints (`readOnlyHint`,
`destructiveHint`, `idempotentHint`, `openWorldHint`), which the Claude and ChatGPT
directories require. Reads are read-only; `start_audit`, `write_ad_copy` and
`record_outreach` write only to the user's own SEO Fix Kit account; `apply_ads_changes`
(destructive) and `publish_ad_draft` change the connected ad account and need the
owner's `confirm: true`. A test fails if a new tool ships without them.

Check the listing with `curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=seo-fix-kit"`.
The registry feeds GitHub's MCP list, PulseMCP and other directories.

Smithery: sign in at smithery.ai/new, enter `https://seofixkit.com/mcp`, and finish the
publish flow. It scans the tools on its own, and reads the server card if the scan
cannot finish. Then complete Settings, Verification on the server page.

The server also lists four prompts (`audit_site`, `quick_wins`, `search_console_opportunities`,
`compare_competitors`) from `shared/mcp-prompts.js`; the public `/ai-prompts` page shows them with
example questions. The Claude connector directory and ChatGPT app submissions, with the reviewer
test account, are in `docs/ai-directories.md`.

## Per-key monthly caps

The account owner can cap each API key's monthly API units under Alerts & API, or with
`PATCH /api/developer/tokens/{id}` and `{"monthly_limit": 5000}` (`null` removes the cap).
Each `/v1` call counts as one unit, and so does each MCP tool call made with that key. A key over its
cap gets `429` with code `API_KEY_MONTHLY_LIMIT` and `reset_at`, which is the first of the next month (UTC).

Every key is also limited to 300 requests a minute (`API_KEY_PER_MINUTE` changes it), counted per key in
`audit_usage` (`api-key-minute:{id}:{minute}`). Over it, the key gets `429` with code `API_KEY_RATE_LIMIT` and a
`Retry-After` of the seconds left in that minute. An MCP tool call counts once: the outer `/mcp` request, not the `/v1`
call it makes inside the Worker. A `/v1` answer of 400, 404, 405, 413, 415 or 422 gives its monthly unit back, so a
mistyped request costs nothing.

A key can expire after 30, 90 or 365 days (`expires_in_days` when you create it; leave it out for a key that never
expires). An expired key gets `401` with code `API_KEY_EXPIRED`, `GET /v1/usage` returns `key.expires_at`, and the
owner gets an email a week before the date.

A key can be read-only (`"access": "read_only"` when you create it, or **Read only** in Alerts & API). It gets the read
scopes plus `read_only`, and `apiAccessStatus` (`worker/lib/auth.js`) refuses it any request that isn't a GET, apart
from `/mcp` itself and the lookup POSTs in `READ_ONLY_POSTS` (fix and profile-edit previews, fix verify, research,
page and draft checks, Search Console query and inspect, Bing lookups, AI visibility explore, mentions and prompt
volumes, ask, ad copy, review drafts and post checks). Everything else gets `403` with code `READ_ONLY_KEY`. MCP tools
call the same routes with the same key, so `apply_cms_fixes` and every other write tool are refused too. For a
read-only key the MCP server doesn't even list them: it keeps tools with `readOnlyHint: true` plus the lookups in
`READ_ONLY_KEY_TOOLS` (`shared/read-only-keys.js`), and starts its instructions with a line saying the key is
read-only. Tools that read by default and write only when given extra inputs (`do_not_contact`,
`competitor_playbook`, `set_tracked_keywords`, `set_rank_devices`, `set_rank_engines`) stay listed for that key with
their write inputs removed (`READ_ONLY_KEY_VARIANTS`); `do_not_contact` keeps only `list` and `check`, and a write
input is refused as an unknown argument. `GET /v1/usage` returns `key.access` (`read_only` or `read_write`), and every OpenAPI operation carries
`x-read-only-key`.

Connected-site access is its own pair of enforced scopes (`shared/cms-scopes.js`). `cms:read` covers every
`/v1/audits/{id}/cms-fixes` and `/redirects` read, preview and verify; `cms:write` covers apply, rollback and setting a
redirect, plus any future `/v1` route under `fix-connections` or `autopilot`. `apiAccessStatus` refuses a key without
the scope with `403 API_KEY_SCOPE` before it spends a unit, and the MCP server leaves the matching tools out of the
list (`CMS_READ_TOOLS`, `CMS_WRITE_TOOLS`). Keys from the Developers page get `cms:read`; `cms:write` only when **Can
change connected sites** is ticked (`"cms_write": true`, refused with `"access": "read_only"`). MCP OAuth tokens get
both, since the owner approves each client on the consent screen, unless the owner ticks **Read-only (can't change
connected sites)** there; that code is stored with `scope = 'cms:read'` and its token gets `cms:read` only. Signed-in browser sessions don't use scopes and keep
their team-role checks. Every OpenAPI operation on these paths carries `x-required-scope`.

`GET /v1/usage` (MCP `get_usage`) also returns the plan's paid data allowance: `data_allowance.total_usd`,
`spent_usd`, `left_usd`, `percent` and `by_feature`, which lists what used it this month (AI answers, rank checks and
AI Overviews, keyword and traffic research, competitor ads, AI drafts and so on), largest first, with dollars and
calls. It's the same split the Billing page shows.

## Search Console filters

`gsc_query` and `POST /v1/search-console/query` accept `brandedClassification` both as a
dimension and as a filter (`equals` with `BRANDED` or `NON_BRANDED`; not alongside a query
filter). `filterLists` matches any of several countries (ISO alpha-3) or devices in one call.
