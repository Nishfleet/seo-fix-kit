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
- LCP parts: the same request asks for Chrome's four image-LCP subparts
  (`largest_contentful_paint_image_time_to_first_byte`, `_resource_load_delay`,
  `_resource_load_duration`, `_element_render_delay`; published since Feb 2025,
  only for pages whose LCP is an image). The latest p75 of each is kept as
  `lcpParts` on every site, shown on the panel, and the LCP finding names the
  slowest part and the fix for it (`LCP_PARTS`, `slowestLcpPart`).
- Teasers show only how many of the 3 measures are poor.

## Switching it on

Use a Google Cloud API key with the **Chrome UX Report API** enabled:
`CRUX_API_KEY`, or the existing `GOOGLE_PAGESPEED_API_KEY` if the same project
has the CrUX API enabled too.

# Your own visitors' speed (first-party beacon)

CrUX only covers sites with enough Chrome traffic and lags by up to a month.
For same-day numbers on any site, a paid report's "Your visitors’ speed" panel
hands out a script tag:

```html
<script async src="https://seofixkit.com/rum.js" data-key="sfk_rum_…"></script>
```

- `/rum.js` (`RUM_SCRIPT` in `shared/real-visitors.js`) measures LCP (with the
  element that loaded last), INP (worst interaction, skipping one per 50),
  CLS (session windows), FCP and TTFB the way Google's `web-vitals` library
  does, and sends one beacon to `POST /api/rum` when the page is hidden.
  Prerendered and back/forward-cache loads are skipped. No cookies, no
  identifiers. `data-sample="0.25"` measures one visit in four.
- The key only lets a page add speed numbers for its own site: beacons whose
  `Origin` is not the report's host (or a subdomain of it) are dropped.
- Stored in D1 (`migrations/0126_real_visitor_speed.sql`) as daily histograms
  per device and metric (`rum_buckets`) plus per-page counts of poor visits
  (`rum_pages`). At most 2,000 visits per site per day are counted; rows are
  deleted after 60 days and with the account.
- `GET /api/reports/:id/real-visitors` returns p75 per device over 28 days,
  the last 7 days against the 21 before, a daily series, and the pages where
  at least a quarter of visits were "poor" (10+ visits).

## Visits from AI answers

The same beacon carries the referrer's host (browsers send only the origin)
and `utm_source`. When either is an AI assistant (ChatGPT, Perplexity,
Copilot, Gemini, Claude, DeepSeek, Grok, Meta AI, Mistral, You.com; list in
`AI_REFERRERS`), the visit is counted per page and engine in `rum_ai_visits`
(`migrations/0127_ai_referrals.sql`). These keep counting past the daily
speed cap (up to 10× it), so the panel shows which pages AI answers send
people to and from which engine. Pages fetched by AI crawlers are a separate
feature (crawler beacon).

## Visitors landing on missing pages

The beacon also sends the page's HTTP status (`PerformanceNavigationTiming.responseStatus`,
Chromium browsers). A visit to a 404 or 410 page is counted in `rum_missing`
(`migrations/0128_missing_pages.sql`) by path and where the visitor came from:
another site's host, one of the site's own pages (the referrer path, sent only
for error pages), or direct. The panel lists the missing pages people actually
reach, so the owner can redirect them and fix their own broken links. Like AI
visits, these keep counting past the daily speed cap, up to 10× it.
