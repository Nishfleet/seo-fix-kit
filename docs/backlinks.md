# Backlinks: linking pages and anchor text

Paid reports, `GET /v1/links` with a paid key and the MCP tool `domain_links`
list page-level backlinks (`linkProfile.backlinks`): the 50 strongest linking
pages with the exact URL they link to, the anchor text, a nofollow flag
(`rel` nofollow, ugc or sponsored), which source domains are new since the
previous crawl and which were no longer seen. It extends the domain-level
[link graph](link-graph.md); the source is Common Crawl's monthly crawl, so no
data subscription.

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

A site appears in a report from the first monthly build after its first paid
audit. Teasers and unpaid keys get the backlink count only, never URLs or
anchors.

## How it is built

`server/build-backlinks.js`, run monthly by `.github/workflows/backlinks.yml`:

1. `prepare` picks the crawl: the workflow input, else the repo variable
   `BACKLINKS_CRAWL`, else the newest `CC-MAIN-*` in
   `index.commoncrawl.org/collinfo.json`.
2. 20 `scan` jobs read `targets.json`, take an evenly spaced sample of
   `max_files` (default 4,000) WAT files from the crawl's `wat.paths.gz`, and
   each stream their share. A WAT record's
   `Envelope.WARC-Header-Metadata.WARC-Target-URI` is the linking page and
   `Envelope.Payload-Metadata.HTTP-Response-Metadata.HTML-Metadata.Links[]`
   (`path` `A@/href` or `AREA@/href`, `url`, `text`, `rel`; field names from
   webarchive-commons, which writes Common Crawl's WAT files) are its links,
   resolved against `Head.Base`. Only links to another registrable domain in
   the target set are kept, at most 20 per source domain and 5,000 per target
   per shard. Each job stops starting new files after 290 minutes and uploads
   its part to `backlinks/<crawl>/parts/`.
3. `publish` merges the parts, keeps 1,000 links per target (one per source
   domain first, then a second, and so on), writes
   `backlinks/<crawl>/<domain>.json.gz` for every target, then the pointer
   `backlinks/current.json` last, and deletes the parts.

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

## Switching it on

1. The `production` environment's `CLOUDFLARE_API_TOKEN` already needs
   **Workers R2 Storage: Edit** for the link graph; nothing new.
2. Deploy, then let paid audits fill `targets.json` (or set
   `BACKLINKS_EXTRA_TARGETS`), and run the workflow once by hand.

## Cost and limits

- Build: free GitHub Actions minutes (public repo, 20 concurrent jobs), about 5
  hours wall time a month. A crawl has about 100,000 WAT files; the default
  4,000 is a 4% sample, so expect the stronger, more-crawled links rather than
  every link. Raise `max_files` only as far as the 290-minute budget allows
  (about 200 files per job with the default).
- Storage: a few KB per target per month in R2. Delete
  `backlinks/<crawl>/` folders older than the previous crawl.
- "New" and "no longer seen" compare two samples, so treat them as hints.
- Check Common Crawl's terms of use (commoncrawl.org/terms-of-use) before
  marketing the data as a standalone product.
