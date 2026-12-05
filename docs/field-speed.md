# Real-visitor speed history (Chrome UX Report)

Paid reports show 40 weeks of Chrome's field data for the site and up to 3
competitors: the 75th percentile on phones for Largest Contentful Paint,
Interaction to Next Paint and Cumulative Layout Shift, now and 12 weeks ago
(`worker/lib/crux-history.js`, `shared/crux-history.js`).

- Source: the
  [CrUX History API](https://developer.chrome.com/docs/crux/history-api)
  (`records:queryHistoryRecord`, origin level, `formFactor: PHONE`,
  `collectionPeriodCount: 40`). Free; Chrome updates it weekly on Mondays.
- Cached in R2 under `crux-history/` for 3 days. Sites with too few Chrome
  visitors get a 404 and are left out.
- Findings: a metric that is not "good" and either got worse over 12 weeks
  (LCP or INP by more than 20% of the "good" limit, CLS by 0.05) or is slower
  than a competitor rated "good", or is "poor" outright.
- Teasers show only how many of the 3 measures are poor.

## Switching it on

Use a Google Cloud API key with the **Chrome UX Report API** enabled:
`CRUX_API_KEY`, or the existing `GOOGLE_PAGESPEED_API_KEY` if the same project
has the CrUX API enabled too.
