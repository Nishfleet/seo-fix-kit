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

Caps are not fixed numbers: `rankPlan` in `shared/rank-plan.js` derives them
from the plan's monthly data allowance (`shared/spend-budget.js`), keeping
70% of it for rank checks and leaving the rest for AI Mode, backlinks and
briefs. That share is split 45% audit-time checks, 20% top-100 checks and 35%
daily checks, renormalised over the kinds a plan has (a Fix Pack has no daily
checks; serper.dev alone has only audit-time checks), and whatever a capped
kind leaves over goes to the others. Raise an allowance and every cap grows
with it. A property test prices each plan from the unit costs and checks it
never passes that share, wastes less than one check's cost unless every kind
is at its ceiling, and never tracks less with more budget.

With today's allowances and DataForSEO set:

| Plan | Keywords per audit | Top-100 checks per audit | Daily keywords |
| --- | --- | --- | --- |
| Fix Pack ($1) | 100 | 50 | none |
| Pro ($5) | 126 | 26 | 21 |
| Agency Workspace ($40) | 969 | 214 | 175 |

With only serper.dev, all of the share goes to audit-time top-10 checks
(Pro 804, Agency 2,000), with no top-100 or daily checks.

## Top 100 and daily checks

Both use DataForSEO's standard queue (`task_post`, then `task_get/advanced`),
about a fifth of the live price: $0.0006 per 10 results, so a top-100 check
counts as $0.006 and a daily top-30 check as $0.0018 (`worker/lib/rank-queue.js`).

- **Top 100**: after each audit, keywords not in the top 10 are posted at
  depth 100, up to the plan's limit. The 15-minute cron collects them and
  saves a snapshot with its depth (`serp_snapshots.depth`, migration 0144).
- **Daily**: the owner ticks "Check my busiest keywords every day" in the
  report's "Google rankings to 100" panel (or `PUT /v1/audits/{id}/rank-depth`
  `{"daily": true}`, MCP `set_daily_rank_checks`). Once a day the cron posts
  the busiest tracked keywords at depth 30; each audit refreshes the list.
  Drops past the site's alert threshold send `rank.dropped` (with
  `source: "daily"`) to webhooks and Slack, Teams or Discord.
- A miss means "not in the top N" for that check's depth, so a keyword at 37
  that a later top-10 check misses is not reported as a drop.
- Every posted task is paid from the monthly allowance up front and counted
  against the daily ceiling. Set `RANK_QUEUE=false` to stop queued checks.
- Read the positions with `GET /v1/audits/{id}/rank-depth` or MCP
  `get_rank_positions` (no data calls).

At about $0.001 per call (serper.dev credits, pay as you go). Unpaid owners
get no calls; their teaser shows only how many tracked keywords are in the
top 10. Each report stores `rankTracking.cost` with the calls it paid for.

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

## Switching it on

```sh
npx cf secret put SERPER_API_KEY
```

Buy credits at serper.dev (prepaid, no monthly plan). Nothing runs until the
key is set.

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

Every paid data call (rank checks, AI Overviews, AI Mode, the Maps rank grid, DataForSEO backlinks)
counts against a monthly allowance per customer, stored in `vendor_spend`
(migration 0118) and set in `shared/spend-budget.js`:

| Plan | Allowance per calendar month |
| --- | --- |
| Fix Pack | $1 |
| Pro | $5 |
| Agency Workspace | $40 |

Cached answers are free. When the allowance runs out, the audit still
finishes and says which keywords were not checked; it resets on the 1st.

Worst case for a Pro customer is $5 a month, 5% of the $99 price, however
many audits they run.

On top of that, all customers together stop at a daily ceiling,
`DATA_SPEND_DAILY_USD` (default $20, UTC day). The first call that crosses
it emails support@seofixkit.com once; no more paid calls run until midnight
UTC.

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
