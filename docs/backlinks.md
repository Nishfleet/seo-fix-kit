# Backlinks: linking pages and anchor text

Paid reports, `GET /v1/links` with a paid key and the MCP tool `domain_links`
list page-level backlinks (`linkProfile.backlinks`): the 50 strongest linking
pages with the exact URL they link to, the anchor text, a nofollow flag
(`rel` nofollow, ugc or sponsored), which source domains are new since the
previous crawl and which were no longer seen. Our own crawler re-checks those
pages every week, so each link shows when it was last seen live, removed links
are listed apart, and links it finds on those pages and their links pages are
added. It extends the domain-level [link graph](link-graph.md); the sources are
Common Crawl's crawls and our own crawler, so no data subscription.

## Whose domains are tracked

Scanning the whole web for every domain is not affordable, so only targets are
kept. When an audit runs for an owner with any paid plan (Fix Pack or
monitoring, `hasAnyPaidPlan`), the Worker adds the audited site and its
competitors (registrable domains) to `backlinks/targets.json` in the
`seofixkit-reports` bucket, with the day it was last seen. Domains not audited
for 120 days drop out; at most 5,000 are kept. The file is rewritten at most
once a week per domain. Two audits finishing in the same instant can drop one
of their updates; the next audit adds it back. The repo variable
`BACKLINKS_EXTRA_TARGETS` (comma-separated domains) adds more by hand.
seofixkit.com is always a target (`backlinkTargetDomains` in `shared/backlinks.js`),
so the Backlinks, News links, Link check and Site watch jobs always have work and
keep our own link data fresh. The Link check crawl exits cleanly until the first
Backlinks build has published.

A site appears in a report from the first weekly build after its first paid
audit. Teasers and unpaid keys get the backlink count only, never URLs or
anchors.

## How it is built

`server/build-backlinks.js`, run every Monday by `.github/workflows/backlinks.yml`:

1. `prepare` picks the crawl: the workflow input, else the repo variable
   `BACKLINKS_CRAWL`, else the newest `CC-MAIN-*` in
   `index.commoncrawl.org/collinfo.json`.
2. 20 `scan` jobs of 4 processes each (80 shards) read `targets.json` and the
   crawl's `wat.paths.gz` (about 100,000 WAT files). Files are taken in a
   spread order (a stride coprime to the count), so any prefix is an even
   sample of the crawl, skipping the ones `backlinks/<crawl>/progress.json`
   marks done. A WAT record's
   `Envelope.WARC-Header-Metadata.WARC-Target-URI` is the linking page and
   `Envelope.Payload-Metadata.HTTP-Response-Metadata.HTML-Metadata.Links[]`
   (`path` `A@/href` or `AREA@/href`, `url`, `text`, `rel`; field names from
   webarchive-commons, which writes Common Crawl's WAT files) are its links,
   resolved against `Head.Base`. Only links to another registrable domain in
   the target set are kept, at most 20 per source domain and 5,000 per target
   per shard. Each process stops starting new files after 290 minutes and
   uploads its part, with the list of files it finished, to
   `backlinks/<crawl>/parts/`.
3. `publish` merges the parts with everything earlier runs found for the same
   crawl (`parts/merged.json.gz`, up to 5,000 links per target plus a count of
   the rest), keeps 1,000 links per target (one per source domain first, then
   a second, and so on), writes `backlinks/<crawl>/<domain>.json.gz` for every
   target, then the pointer `backlinks/current.json` last, and updates
   `progress.json`. The next Monday continues where this run stopped, so a
   crawl is read in full over a few weeks (more runs by hand go faster). When
   a newer crawl appears the build moves to it; the crawl before is kept for
   "new" and "no longer seen", and the one before that is deleted.

"New" and "no longer seen" are only shown while the two crawls were read to a
similar depth (within 80% to 125% of the files), so a crawl that is only a few
weeks into its scan does not make every link look new.

The Worker (`worker/lib/backlinks.js`) reads the pointer once per 10 minutes
and one small file per lookup (plus the previous crawl's file for new and lost
source domains). Links are ordered by the source domain's authority when it is
among the target's 50 strongest referring domains in the link graph, otherwise
in build order. Backlinks ride on the link profile, so they show only once the
link graph is published too. No pointer: nothing is shown and nothing fails.

Run one shard locally against downloaded WAT files:

```sh
echo '{"domains":{"example.com":"2026-12-01"}}' > targets.json
node server/build-backlinks.js scan --crawl CC-MAIN-2026-34 --targets targets.json --files a.warc.wat.gz,b.warc.wat.gz
```

## Our link crawler

`server/crawl-links.js`, run every Thursday by `.github/workflows/link-check.yml`,
fetches up to 300 linking pages per target that are due (one per source
domain first), from Common Crawl, the news links below and its own earlier
finds, and up to 2 links pages one hop away on
each (URLs or anchors like resources, partners, sponsors, links, directory).
It sends `SEOFixKitBot/1.0` with a link to https://seofixkit.com/bot and is polite:

- reads `robots.txt` once per site and obeys it for `SEOFixKitBot` (else
  `*`); an unreachable `robots.txt` (5xx, 429, timeout) means stay out,
- waits at least 2 seconds between requests to a host, longer if
  `Crawl-delay` asks (a delay over 30 seconds skips the site), at most 30
  pages per host and 60,000 per run,
- never fetches IP addresses, ports or local names, reads at most 2 MB of
  HTML, and never fetches Google.

For each linking page it records `live` (the page still links to the site,
with the current anchor and nofollow), `removed`, `page-gone` (404 or 410) or
`unchecked` (blocked or failed; the last verdict is kept), and new links to the
site on the pages it read, to `backlinks/live/<domain>.json.gz`. A page with
a `nofollow` robots meta tag or `X-Robots-Tag` counts its links as nofollow.
Reports show "live" with the check date, list removed links apart, and add the
new ones (at most 300 per site) as found by our crawler.

Pages that give the same answer are re-checked less often: after 1, 2 and 3
unchanged checks a page waits 2, 4 and then 8 weeks, and any change brings it
back to weekly. A page not fetched in a run keeps its last answer and date.

Site owners can block it with `User-agent: SEOFixKitBot` / `Disallow: /`.

## Links from the news

`server/build-news-links.js`, run daily by `.github/workflows/news-links.yml`
(4 jobs, up to 110 minutes), reads Common Crawl's CC-NEWS WARC files
(`crawl-data/CC-NEWS/YYYY/MM/warc.paths.gz`, news pages fetched within hours,
new files all day), newest first, skipping the ones
`backlinks/news/progress.json` lists for this month and last. Only `200`
HTML responses are read; links are taken the same way as by our crawler (a
`nofollow` robots tag or header makes them nofollow), at most 20 per source
domain per target and run. `publish` merges them into
`backlinks/news/<domain>.json.gz`: the first date each link was seen, kept
for 120 days, newest 1,000. Reports add them as "in the news <date>" and list
them as fresh links; the link crawler re-checks them like any other.

With no tracked site to look for, `scan` says so and exits 0 (nothing to scan
is not a failure) and `publish` merges nothing and exits 0. A broken fetch or
a bad `--shard` still exits non-zero.

## Data age

Report panels say how old each source is (link graph, backlinks crawl, last
re-check, news links, the oldest Google result read for AI Overviews), so
nothing stale passes as fresh.

## Site watch

`server/watch-sites.js`, run daily by `.github/workflows/site-watch.yml`,
reads every tracked site's sitemaps (from `robots.txt`, else `/sitemap.xml`;
up to 12 files a site, newest child sitemap first; gzipped sitemaps are
skipped) and the RSS or Atom feeds its homepage links to, with the same polite
fetcher and robots rules as the link crawler. `watch/<domain>.json.gz` keeps
FNV-1a hashes of up to 50,000 known URLs and the pages first seen in the last
90 days (with title, date and whether the sitemap or the feed showed it). The
first run learns the site and only counts pages dated in the last 90 days as
recent; after that, any URL not seen before is new that day.

Paid reports show, for the site and its competitors, how many pages each
added this week and in 30 days, with the newest three, in the links panel.

## Switching it on

1. The `production` environment's `CLOUDFLARE_API_TOKEN` already needs
   **Workers R2 Storage: Edit** for every data run.
2. Deploy, then let paid audits fill `targets.json` (or set
   `BACKLINKS_EXTRA_TARGETS`), and run the Backlinks workflow once by hand; the Link check crawl runs
   after it on Thursday (or by hand) with the same secrets.

Until the token has that permission, the scheduled data runs (backlinks, news
links, link check, link graph, site watch) see HTTP 403, skip their work and
finish with a "no R2 access" warning instead of failing. Any other answer, such
as a rejected token (401), still fails the run.

## Cost and limits

- Build: free GitHub Actions minutes (public repo, 20 concurrent jobs), about 5
  hours wall time a week, plus one 5-hour crawler job. A crawl has about
  100,000 WAT files; each run reads as many as fit in 290 minutes and the next
  run continues, so coverage grows each week until the whole crawl is read.
  `backlinks/current.json` shows `files` read out of `crawlFiles`.
- Storage: a few KB per target per crawl in R2, plus the merged parts of the
  crawl being read. Domain files two crawls old are deleted when a new crawl
  is published.
- "New" and "no longer seen" compare two samples, so treat them as hints.
- Check Common Crawl's terms of use (commoncrawl.org/terms-of-use) before
  marketing the data as a standalone product.

## Backlinks to missing pages (Wayback Machine)

On paid audits, the 30 pages of the site with the most linking domains in our
index (`linkTargets` in `shared/wayback.js`) are fetched once through
`fetchPublicUrl`. Any that answer 404 or 410 are listed in the link panel as
"Backlinked page answers 404", with the linking sites. For up to 10 of them the
Wayback Machine CDX API (`limit=-1&fastLatest=true&filter=statuscode:200`)
gives the last good capture; its title is read from the raw `id_` copy, so the
owner can see what the page was and redirect it to the closest live page.
Code: `worker/lib/broken-link-targets.js`. Lookups that fail or time out (10 s)
are skipped.

## Paid backlink data (DataForSEO)

With `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` set (the same keys as AI
Overviews), each paid audit also asks DataForSEO's Backlinks API for the
audited site's live backlinks (`worker/lib/paid-backlinks.js`):
`POST https://api.dataforseo.com/v3/backlinks/backlinks/live` with
`mode: one_per_domain`, `limit: 100`, `order_by: ["domain_from_rank,desc"]`,
`backlinks_status_type: live`, `exclude_internal_backlinks: true` and
`rank_scale: one_hundred` (request and item fields from DataForSEO's official
TypeScript client models).

- It returns the strongest link from each of the 100 strongest referring
  sites plus DataForSEO's count of live backlinks. Links whose linking page we
  already have are not repeated; the rest join the list with DataForSEO's
  0 to 100 domain rank and a "new" mark when first seen in the last 30 days.
  Their target pages go through the same broken-page and Wayback check.
- Cost: DataForSEO lists $0.024 a request plus $0.000036 a row, so 100 rows is
  about $0.028; we count $0.03. The answer is cached in R2
  (`link-cache/dataforseo-backlinks/<domain>.json`) for 7 days, so weekly
  monitoring costs about $0.13 a site a month.
- Only owners with a paid plan trigger a call, and every call counts against
  the monthly data allowance and the daily ceiling in
  [rank tracking](rank-tracking.md#monthly-data-allowance-per-customer).
  DataForSEO dropped the Backlinks API's $100 monthly minimum on 1 July 2026,
  so there is no subscription; check your account's pricing page before you
  rely on that.
- Only the audited site is looked up, not competitors, to keep the cost to
  one call per site a week.

Set `PAID_BACKLINKS` to `false` to turn it off while keeping AI Overviews.
