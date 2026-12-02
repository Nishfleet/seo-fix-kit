# Link graph: authority and referring domains

Every audit, the API (`GET /v1/links?domain=&competitors=`) and the MCP tool
`domain_links` show an authority score (0 to 100), the referring-domain count
and the 50 strongest referring domains for any domain, plus the link gap
against up to 5 competitors: domains that link to them but not to you. No data
subscription: the source is Common Crawl's free domain-level web graph
(about 118M domains and 2.8B domain-to-domain links per release). Paid sites
also get page-level backlinks with anchor text: see [backlinks.md](backlinks.md).

## How it is built

`server/build-link-graph.js`, run monthly by `.github/workflows/link-graph.yml`:

1. Streams the release's `-domain-vertices`, `-domain-ranks` and
   `-domain-edges` files from `data.commoncrawl.org`.
2. **Authority** = log-scaled place in Common Crawl's harmonic centrality and
   PageRank orderings (`authorityScore` in `shared/link-graph.js`): the top
   domain is 100, the top 1,000 sit near 80, the median near 20.
3. **Referring domains** = distinct domains linking in (self links dropped).
   For domains with more than 120 referrers only sources with authority 25+
   are considered for the top-50 list; the count is always the full one.
4. Writes 16,384 gzipped JSON shards (by FNV-1a of the domain) into ~90 MB
   pack files, a binary index and a manifest, then uploads them to the
   `seofixkit-reports` bucket under `link-graph/<release>/`. The pointer
   `link-graph/current.json` is written last, so a half-finished upload is
   never read.

The Worker (`worker/lib/link-graph.js`) reads the pointer and index once per
10 minutes, then one ranged read of one shard per lookup, cached in memory.
Hosts are mapped to their registrable domain (`shop.example.co.uk` →
`example.co.uk`) with a short list of common two-label suffixes.

## Who sees what

- Paid reports, a paid API key and MCP: everything.
- Teaser reports and unpaid API keys: the score, the referring-domain count
  and how many link-gap domains exist, never the lists.

## Switching it on

1. The repo's `production` environment already has `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` (D1 backup). Give that token **Workers R2 Storage:
   Edit** on the account.
2. Set the repo variable `LINK_GRAPH_RELEASE` to the newest web graph name
   from commoncrawl.org's web graph announcements (for example
   `cc-main-2026-may-jun-jul`), then run the workflow once by hand. Update the
   variable when Common Crawl publishes a new graph; the monthly run rebuilds it.
3. Nothing else: reports pick the data up within 10 minutes.

## Cost and limits

- Build: free GitHub Actions minutes (public repo), about 1 to 2 hours.
- Storage: a few GB per release in R2 at $0.015 per GB-month. Delete old
  `link-graph/<release>/` folders after a new one is live.
- Coverage is what Common Crawl crawled: strong for established sites, thin
  for brand-new ones. It refreshes monthly, not live.
- Check Common Crawl's terms of use (commoncrawl.org/terms-of-use) before
  marketing the data as a standalone product.
