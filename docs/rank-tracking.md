# Google rank tracking and keyword difficulty

Paid audits check where the site ranks in Google's top 10 for its top keywords
(Search Console queries or imported rows, busiest first), where up to 5
competitors rank for the same searches, and how hard each keyword is.
Approved 2026-12-02: a pay-per-call Google results API, paying customers
only, capped per plan. No subscription.

## How it works

- **Positions** (`worker/lib/rank-tracking.js`): one call per keyword to
  serper.dev (`POST https://google.serper.dev/search`, top 10, the site's
  market and language from `shared/keyword-volume.js`). Answers are cached in
  R2 (`serp-cache/`) for 6 days, so a re-audit or another customer asking for
  the same keyword in the same market costs nothing.
- **Difficulty** (`keywordDifficulty` in `shared/rank-tracking.js`): the
  authority (`docs/link-graph.md`) of the top 10 results, weighting the top
  results most. Unknown until the link graph is published.
- **History**: weekly monitoring re-audits (Pro and Agency) re-check the same
  keywords, so each report carries that week's positions.

## Caps and cost

`rankPlan` in `shared/rank-plan.js` gives each plan fixed ceilings and fills
them in order (live, then weekly, then daily) only as far as 70% of the plan's
monthly data allowance (`shared/spend-budget.js`) pays for. A property test
checks it never passes that share and never tracks less with more budget.

| Plan | Live per audit | Keywords tracked | Daily keywords | Monthly cost |
| --- | --- | --- | --- | --- |
| Fix Pack ($2) | 25 | 100 | none | about $0.12 per audit |
| Pro ($30) | 25 | 300 | 100 | about $2.71 |
| Agency Workspace ($100) | 50 | 1,000 | 250 | about $7.26 |
| Pro or Agency with the add-on | same | at least 500 | 500 | add-on adds $10 |

With only serper.dev, every tracked keyword is checked live at the audit and
there are no queued or daily checks.

## Live, weekly, daily and Search Console checks

Queued checks use DataForSEO's standard queue (`task_post`, then
`task_get/advanced`) at $0.0006 per 10 results, a fifth of the live price.
Every check reads the top 10 (`WEEKLY_DEPTH`, `DAILY_DEPTH`).

Google checks (live, queued and the key check) send
`resolve_poisoned_results: false`. DataForSEO otherwise re-fetches a results
page it marks as poisoned and bills one extra page for it. The re-fetch is off
so the plan costs in `shared/rank-plan.js` stay true. Once DataForSEO keys are
set, compare a sample of keywords with it on and off before customers rely on
the ranks. If positions differ, turn it on and add the extra page to
`queuedCost` and the live price in `shared/rank-plan.js`, which roughly
doubles the rank cost per plan.

- **Live**: the busiest keywords (`live`) are checked during the audit, with
  top results, difficulty, competitors and AI Overviews.
- **Weekly**: the other tracked keywords are posted to the queue after each
  audit (`kind = 'weekly'`), skipping those on daily checks (with both devices,
  only the half of the daily cap the daily run checks). The 15-minute
  cron collects them into `serp_snapshots`.
- **Daily**: the owner ticks "Check my busiest keywords every day" in the
  report's "Google rankings" panel (or `PUT /v1/audits/{id}/rank-depth`
  `{"daily": true}`, MCP `set_daily_rank_checks`). Once a day the cron posts
  the busiest tracked keywords; each audit refreshes the list. Drops past the
  site's alert threshold send `rank.dropped` (with `source: "daily"`), and gains,
  top 3 / top 10 crossings and ranking-page switches send `rank.improved` and
  `rank.page_changed` (see serp-insights.md).
  With devices set to both, the daily run splits the plan like an audit does:
  desktop checks the first half under the plain market, and mobile
  (`kind = 'daily-mobile'`) checks the busiest of those under `<market>:mobile`.
  Every rank alert carries `device` (`desktop` or `mobile`); mobile alerts name the
  engine "Google (mobile)". The rank depth panel, `GET /v1/audits/{id}/rank-depth` and
  MCP `get_rank_positions` count only the keywords the daily run checks
  (`plan.dailyKeywords`, half the cap with both devices), list each daily row's
  `dailyDevices`, and add a `mobile` position per row read from `<market>:mobile`.
- **Search Console moves**: on the same daily run, the site's other tracked
  keywords are compared in Search Console (days 3-5 ago against days 6-12
  ago, free). Up to 10 a day whose position moved by 3 or more get an extra
  queued check (`kind = 'search-console'`), which can also raise drop alerts.
- Past the top 10, the panel shows the Search Console position instead.
- **Add-on**: `rank_daily_500` (`DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID`)
  is a monthly Dodo subscription. Each payment raises daily keywords to 500
  for 31 days and adds $10 to that month's data allowance; subscription events
  for it are ignored, and renewals are matched through the subscription's product (`addon_purchases.kind = 'rank_daily'`).
- Every posted task is paid from the monthly allowance up front and counted
  against the daily ceiling. Set `RANK_QUEUE=false` to stop queued checks.
- Read the positions with `GET /v1/audits/{id}/rank-depth` or MCP
  `get_rank_positions` (no data calls).

At about $0.001 per call (serper.dev credits, pay as you go). Unpaid owners
get no calls; their teaser shows only how many tracked keywords are in the
top 10. Each report stores `rankTracking.cost` with the calls it paid for.

## Ranking trend

`shared/rank-trend.js` `rankTrend(keywords)` turns each keyword's `history` into one point per check day. Each keyword
carries its latest position forward. A point holds visibility (the CTR-weighted share from `clickShare`, where #1 on
every keyword is 100%), the average position (unranked counts as one past the deepest position seen, at least 11), and
the counts in the top 3, 10 and 20. `trendWithin` cuts it to the 30/90/365-day range, starting at the range's left edge.
`RankTrendChart.jsx` draws it at the top of the rankings panel with the site's notes and Google update markers, a
hidden table and a CSV export. The client report's Rankings section draws the visibility line (`rankTrendSvg`).

## Saved keywords

Each site keeps a saved keyword list (`rank_keywords`, migration 0205;
`worker/lib/rank-keywords.js`). Keywords pasted when an audit starts are saved with
source `audit`; the rankings panel ("Your keywords"), `PUT /v1/audits/:id/rank-keywords`
`{ "add": [...], "remove": [...] }` and MCP `set_tracked_keywords` add (`manual`) or
remove them. The plan's keyword cap limits the list (422 past it).

`rankTrackingForAudit` tracks saved keywords first, in the order they were added, then
fills the rest of the cap with the top Search Console queries (`trackedKeywordOrder`).
So scheduled audits, which carry no pasted list, keep checking them, sites without
Search Console still get rank tracking, and target keywords with no impressions yet are
tracked. Daily checks copy the tracked list, so they keep them too.

## Desktop, mobile or both

Each site picks the device its checks use (`rank_device_sites`, migration
0152; default desktop) in the rankings panel, `GET/PUT /api/reports/:id/rank-devices`,
`GET/PUT /v1/audits/:id/rank-devices` or MCP `set_rank_devices`. It applies from
the next audit.

- **Mobile** asks DataForSEO with `device: "mobile"`, `os: "android"` for every
  keyword. Those positions are saved under the plain market, like desktop.
- **Both** splits the plan's checks: half the keywords on desktop, the same
  keywords again on mobile, so a Pro audit runs 25 + 25 instead of 50. Each keyword
  gets a `mobile` block (position, URL, history), the report gets a
  `mobileSummary`, and the mobile results are saved under the market `US:mobile`
  (and so on), so they never mix into desktop history, drops or insights.
- serper.dev has no mobile results, so without DataForSEO a mobile choice falls back
  to desktop with a warning, and the panel disables the mobile buttons.
- Mobile results are cached separately (`serp-cache/dataforseo/<gl>-<hl>-mobile/`).

## Bing and Yahoo

The same setting row holds `engines` (migration 0201 adds the column to
`rank_device_sites`; empty by default). PUT `{ "engines": ["bing"] }` to the
rank-devices routes or call MCP `set_rank_engines`; `[]` stops them.

- After each audit, every tracked keyword is posted to
  `serp/bing/organic/task_post` or `serp/yahoo/organic/task_post` on the standard
  queue (top 10, desktop, `kind` = the engine) and collected by the same cron.
- They are paid from the plan's monthly allowance (`engineCost`): a Bing top 10 is one
  queued page, a Yahoo top 10 is counted as two because Yahoo pages hold fewer than
  10 results.
- Results are saved under the market `US:bing` / `US:yahoo` (the rank task row
  carries that market, which also picks the endpoint for `task_get`), so they never
  mix into Google history. Drops on them send the drop email ("fell on Bing") and
  the `rank.dropped` webhook with `engine`.
- The report gets `rankTracking.engines`: one block per engine with its latest
  position per keyword, the previous one, a summary and how many are still waiting.
- Needs DataForSEO and the queue (`RANK_QUEUE` not `false`); otherwise the panel
  disables the buttons and no checks are posted.

## Search country

Each site has one search country (migration 0218 adds `market` to
`rank_device_sites`; empty means "from the domain"). PUT `{ "market": "GB" }` to
the rank-devices routes, pass `market` to MCP `set_rank_engines`, or pick it in
the rank panel; `""` goes back to the domain's own. `siteMarket` reads it for rank
checks, keyword volumes and ideas, research, briefs, the content score, content
inventory, the Maps grid, citation directories, keyword trends and rank imports.
Snapshots are stored per market, so a change starts a new history, and it clears
the city or ZIP code, which belongs to the old country. Daily checks move with
it: `saveSiteMarket` updates `rank_daily_sites.market` at once, and each daily
run reads `siteMarket` again and fixes a stale row. When nothing is chosen
and the page's `<html lang>` names a different supported country (`en-GB`), the
settings carry `suggestedMarket` and the panel offers it as one click.

## City or ZIP code

The setting row also holds one place (migration 0207 adds `place_code` and
`place_name` to `rank_device_sites`). PUT `{ "place": "Leeds" }` (or a ZIP code,
or a full name such as `Springfield,Illinois,United States`) to the rank-devices
routes, or pass `place` to MCP `set_rank_engines`; `""` stops it.

- The name is matched against DataForSEO's free
  `serp/google/locations/{country}` list for the site's market. An exact city wins
  over a postal code or district; a name that still matches more than one place
  returns 422 with `suggestions`, and nothing is saved.
- After each audit, every tracked keyword is posted to the Google organic queue
  with that `location_code` (top 10, desktop, `kind` = `place`) and paid from the
  allowance like any other queued page.
- Results are saved under the market `US:near<code>`, so they never mix into the
  country-wide history. Drops send the drop email ("on Google near Leeds") and the
  `rank.dropped` webhook with `place`. Looker rows carry `location` (the place
  name, or "Whole country") and `location_code`, so place and national rows
  never average together.
- The report shows the place as another block in `rankTracking.engines`
  (`engine` = `google`, `key` = `near<code>`, `place` = its name).
- With no place saved and Google Business Profile connected, the settings carry
  `businessPlace` (the listing's town, else its postal code) and the panel offers
  it as a one-click choice. Nothing is checked or spent until the owner sets it.
- White-label client reports and their PDF get a Rankings table: each tracked
  keyword's Google position, then one column per extra engine and the place.

## Switching it on

```sh
npx cf secret put SERPER_API_KEY
```

Buy credits at serper.dev (prepaid, no monthly plan). Nothing runs until the
key is set.

### Provider order and fallback

Google result lookups go through one router (`worker/lib/provider-router.js`,
order in `shared/data-routes.js`). With both keys set, DataForSEO answers first
and Serper takes over when DataForSEO errors or times out. A provider that
failed without billing is refunded to the allowance, so only the answering call
counts against the plan's spend cap. Set `SERP_ROUTE=serper,dataforseo` to put
Serper first. Mobile checks only use DataForSEO. The stored answer records its
`provider` and, after a fallback, `fellBackFrom`.

### Litescrape (off until its accuracy check passes)

Litescrape is a third Google results provider at about $0.15 per 1,000 calls
(`$0.0003` is charged per lookup, which covers the extra call when an AI
Overview loads separately). It reads `GET /api/google/search` with
`resolve_all_links=false` and maps its SerpApi-style page onto the same ranks,
AI Overview and page features as Serper. Its 402, 429 and 503 replies are not
billed and fall through to the next provider.

It stays off until both `LITESCRAPE_API_KEY` and `LITESCRAPE_LIVE=true` are
set, and even then it comes last. Before switching it on, run the accuracy
check against DataForSEO with at least 200 keywords:

```sh
DATAFORSEO_LOGIN=… DATAFORSEO_PASSWORD=… LITESCRAPE_API_KEY=… \
  node --import ./test/cloudflare-workers-hooks.mjs server/litescrape-accuracy.js keywords.txt US report.json
```

It passes when at least 95% of DataForSEO's top-10 domains sit within one
place of the same domain in Litescrape's results, and the two agree on whether
an AI Overview shows for at least 90% of keywords (`shared/serp-accuracy.js`).
The report lists up to 50 misses. Once it passes, set `LITESCRAPE_LIVE=true`
and `SERP_ROUTE=litescrape,dataforseo` to answer live lookups from Litescrape
with DataForSEO as the fallback. Queued daily and weekly checks stay on
DataForSEO. Never call the `submit_feedback_for_this_response_here` link in
its replies.

## Google AI Overviews

Set DataForSEO credentials and every rank check also reads Google's AI
Overview for that keyword: whether Google shows one, which sites it cites,
and whether it cites this site or a competitor. The report gets an "AI
Overviews" panel and the teaser says how many keywords show one and how many
cite the site. DataForSEO is pay per call with no monthly plan (live SERP
about $0.002 plus $0.0006 to load the overview); we count $0.003 a keyword.
When both keys are set, DataForSEO answers rank checks too, so a keyword costs
one call, not two. With only `SERPER_API_KEY`, overviews show only if Serper's
answer includes one.

```sh
npx cf secret put DATAFORSEO_LOGIN
npx cf secret put DATAFORSEO_PASSWORD
```

## Google AI Mode

With DataForSEO set, the first 20 tracked keywords of an audit are also asked
in Google's AI Mode (`POST /v3/serp/google/ai_mode/live/advanced`, $0.004 a
keyword, cached 6 days like rank checks). AI Mode answers come back in the
same shape as the AI Overview item, so the same parser lists the cited sites.
DataForSEO serves AI Mode for English in the US, UK and India, so other
markets are skipped. The AI Overviews panel adds who AI Mode cites per
keyword. Each call counts against the customer's monthly allowance below.
Set `AI_MODE_TRACKING` to `false` to turn it off.

## Monthly data allowance per customer

Every paid data call (rank checks, AI Overviews, AI Mode, the Maps rank grid, DataForSEO backlinks,
and every AI engine answer, judged or explored, at its real token and search cost)
counts against a monthly allowance per customer, stored in `vendor_spend`
(migration 0118) and set in `shared/spend-budget.js`:

| Plan | Allowance per calendar month |
| --- | --- |
| Fix Pack | $2 (its one site, 30 days) |
| Pro | $30 |
| Agency Workspace | $100 |

Cached answers are free. When the allowance runs out, the audit still
finishes and says which keywords were not checked; it resets on the 1st, or
straight away when the customer adds data credits.

Full normal Pro use (rank tracking at its ceilings, one AI-tracked site with
20 prompts weekly on Claude, Gemini and AI Mode, volumes, a few backlink pulls)
costs about $20 a month, so it never meets the cap. Worst case is $30, 30% of
the $99 price, however much they run.

The allowance is the only thing that stops a paying customer. Two guards sit
beside it, and neither stops anyone else:

- Burn cap: one account may spend half its month (`BURN_DAY_SHARE`) in one UTC
  day. Past that only that account pauses until midnight UTC, support gets one
  email, and the allowance meter says when it resumes. Normal use spends a few
  percent a day, so this only catches a fault loop or abuse.
- Runaway alert: when the whole app's spend for the UTC day reaches 80% and
  then 100% of paying customers' allowances / 30 x 3 (never below $20;
  `DATA_SPEND_ALERT_USD` sets it by hand), support gets one email each, with
  the biggest accounts. It never pauses calls.

Spend with no paying customer behind it (the founder account, system jobs)
keeps the fixed daily ceiling `DATA_SPEND_DAILY_USD` (default $20).

## Google Maps rank grid

When an audit has local SEO details (a business name, ideally the address),
paid audits also check the business's Google Maps position from a square
grid of points centred on its listing (`worker/lib/local-rank-grid.js`).
The customer picks the size (3 by 3 up to 13 by 13, default 5 by 5) and the
spacing (0.25 to 10 km, default 1 km) next to the local keywords; anything
else snaps back to the default (`gridSetting` in `shared/local-rank-grid.js`).
It uses serper.dev's `/places` to find the listing and `/maps` with
`ll=@lat,lng,<zoom>z` for each point (zoom 15 at 0.5 km or less, 14 at 1 km,
13 up to 3 km, 12 beyond), the same `SERPER_API_KEY` as rank checks.
A big grid costs size² calls per keyword ($0.51 per keyword at 13 by 13), so
before calling, the audit checks only as many keywords as whole grids fit in
the plan's remaining monthly allowance and says how many it skipped.

The table below is for the default 5 by 5 grid.
Keywords: the local keywords the customer entered, then their busiest search
keywords.

| Plan | Keywords per audit | Worst case per audit |
| --- | --- | --- |
| Fix Pack | 1 | $0.08 |
| Pro | 3 | $0.23 |
| Agency Workspace | 3 | $0.23 |

At $0.003 a Maps call (counted high on purpose). Answers are cached 6 days and
every call counts against the same monthly allowance and daily ceiling as
rank checks. The report shows a coloured grid per keyword and who takes the
top 3 where the business does not; the teaser says only how many points it
makes the top 3 at.

The listing is the `/places` result whose phone matches the business phone,
then one with the business name on the address's street, then the first
name match. From then on a place counts as the business only when its `cid`
or `placeId` matches that listing (`sameBusiness`), so another branch of the
same chain or a rival with a similar name ("Smile Dental York", "Smile Dental
Care") is a rival, never the business's own rank. Names are compared only
when Google gives no id. Rival tallies skip the business's own top 3 spot by
its rank, not by name.

## Local SEO pack

Built from the Maps grid and a directory check, for paid audits with local
SEO details (`shared/local-seo-pack.js`, `worker/lib/local-citations.js`):

- **Directory listings**: up to 50 directories in `shared/citation-directories.js`,
  picked by country and trade (home services, health, legal, hospitality).
  For each, one serper.dev search `"Business Name" City site:directory` finds
  the listing and checks the phone in its snippet. Bing Places and Apple
  Business Connect can't be searched, so they are listed "check by hand".
  Capped at 15 directories (Fix Pack) or 30 (Pro, Agency) per audit, cached
  14 days, $0.001 each, inside the same monthly allowance.
- **Rival citation gap** (`shared/citation-gap.js`): for the top 5 Maps rivals
  (3 on Fix Pack), one serper.dev search `"Rival Name" "phone"` each (name and
  city when there is no phone), plus one for your own business. Sites that
  mention a rival by name or phone are collected by registrable domain.
  Social, review and search sites, each business's own domain, and anywhere you
  are already listed are dropped. Each site is ranked by how many rivals it
  lists. Sites shared by 2 or more rivals become a finding; every gap row is
  in the panel and appended to `citations.csv`. Up to 6 calls per audit at
  $0.001, cached 14 days, inside the same allowance.
- **Profile consistency**: the Maps listing's name, primary category and
  website against the name you entered, the categories the local leaders use,
  and this domain.
- **Review gap**: your review count and rating against the businesses that
  take the top 3 most often across the grid, with a target that beats the
  leader.
- **Fix file**: `citations.csv` lists every directory (missing first, then by
  importance) with the link to add or edit it and the name, address, phone,
  website, category and description filled in to paste.

### Review requests

When the audit knows the Google listing (Business Profile `metadata.newReviewUri`
or `placeId`, else the Maps grid's `placeId`), the report adds a review
request kit (`shared/review-requests.js`, `ReviewRequestPanel.jsx`): the
Google write-review link, a QR code and printable card, and editable email
and text templates. Every edit is checked live for review gating, rewards and
asking for 5 stars (Google policy, FTC 16 CFR 465).

## Bring your history

Switching from another rank tracker keeps its history. Upload its CSV export
from the rank tracking panel (or `POST /v1/audits/{audit_id}/rank-history`,
MCP `import_rank_history`), and past positions join the keyword charts.

- Formats (`shared/rank-import.js`): a Keyword column plus either Date and
  Position columns (AccuRanker, AgencyAnalytics' import template) or one
  column per date (Semrush Position Tracking, SE Ranking, Wincher). Dates may
  be ISO, `20261101` inside a column name, `01.11.2026`, `11/01/2026` or
  `Nov 1, 2026`. Semrush's per-date landing-page columns become the ranking URL.
- Values like `-`, `>100`, `100+` or `n/a` mean "not ranking". A blank cell
  means "not checked" and is skipped. Up to 2,000 keywords and five years back.
- Rows are written to `serp_snapshots` with `source = 'imported'` at noon UTC
  on their date. They never replace one of our own checks, and the same file
  imported twice adds nothing. Importing costs no data calls.
