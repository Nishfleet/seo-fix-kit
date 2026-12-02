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

| Plan | Keywords per audit | Worst case per audit |
| --- | --- | --- |
| Fix Pack | 20 | $0.02 |
| Pro | 50 | $0.05 |
| Agency Workspace | 100 | $0.10 |

At about $0.001 per call (serper.dev credits, pay as you go). Unpaid owners
get no calls; their teaser shows only how many tracked keywords are in the
top 10. Each report stores `rankTracking.cost` with the calls it paid for.

## Switching it on

```sh
npx cf secret put SERPER_API_KEY
```

Buy credits at serper.dev (prepaid, no monthly plan). Nothing runs until the
key is set.
