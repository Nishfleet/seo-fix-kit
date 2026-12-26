# Keyword and backlink research (pay per call)

The report's "Keyword and link research" panel, `POST /v1/audits/{id}/keyword-research`,
`POST /v1/audits/{id}/backlink-depth` and the MCP tools `keyword_research`,
`backlink_report`, `bulk_domains` and `backlink_history` look up data on demand from DataForSEO, paid per call from the
plan's monthly data allowance (`shared/spend-budget.js`) and inside the daily
ceiling. There is no subscription and no bulk purchase. We still don't try to
match Ahrefs or Semrush on whole-web size (`docs/market.md`): these lookups narrow
the gap for the keywords and domains a customer actually asks about.

| Lookup | DataForSEO endpoint | Counted cost | Cached (shared by all customers) |
| --- | --- | --- | --- |
| Keywords related to a seed (100) | `dataforseo_labs/google/related_keywords/live` | $0.024 | 30 days per market and seed |
| Phrases that contain a seed (100) | `dataforseo_labs/google/keyword_suggestions/live` | $0.024 | 30 days per market and seed |
| Questions that contain a seed (100) | `keyword_suggestions/live` with a question-word regex filter | $0.024 | 30 days per market and seed |
| Keyword ideas on a topic (100) | `dataforseo_labs/google/keyword_ideas/live` | $0.024 | 30 days per market and seed |
| Keywords a domain ranks for (100) | `dataforseo_labs/google/ranked_keywords/live` | $0.024 | 14 days per market and domain |
| A domain's top pages (100) | `dataforseo_labs/google/relevant_pages/live` | $0.024 | 14 days per market and domain |
| A domain's traffic overview and history | `domain_rank_overview/live` + `historical_rank_overview/live` | $0.0213 | 14 days per market and domain |
| Amazon searches for a seed (`mode: amazon`, 100) | `dataforseo_labs/amazon/related_keywords/live`, monthly Amazon search volume | $0.024 | 30 days per market and seed |
| YouTube suggestions for a seed (`mode: youtube`) | `serp/google/autocomplete/live/advanced` with `client: youtube`; YouTube publishes no search counts, so rows keep its order | $0.002 | 30 days per market and seed |
| Keywords an App Store app ranks for (`mode: app_store`, 100) | `dataforseo_labs/apple/keywords_for_app/live`, store search volume and the app's position | $0.024 | 14 days per market and app |
| Keywords a Google Play app ranks for (`mode: google_play`, 100) | `dataforseo_labs/google/keywords_for_app/live` | $0.024 | 14 days per market and app |
| Worldwide volume by country (`keyword-metrics` with `global: true`, up to 100) | `keywords_data/clickstream_data/global_search_volume/live`: all-locations monthly searches and the top 10 countries with share | $0.18 a call, whatever the number of keywords; only keywords not seen in 30 days are bought | 30 days per keyword, shared |
| Keyword metrics (up to 100) | `dataforseo_labs/google/keyword_overview/live` | $0.01 + $0.0001 a keyword | 30 days per market and list |
| Pages on a topic (`mode: content`, 100) | `content_analysis/search/live`, strongest sites first; own site removed and sites already linking to you marked on read | $0.03 | 7 days per topic |
| Competitor domains (20) | `dataforseo_labs/google/competitors_domain/live` | $0.012 | 14 days per market and domain |
| Google page one | `serp/google/organic/live/advanced` (or Serper) | the results call's cost | 6 days per market and term |
| Backlink summary | `backlinks/summary/live` | $0.025 | 7 days per domain |
| 12-month backlink history | `backlinks/history/live` | $0.025 | 30 days per domain |
| Backlinks report (`report`: backlinks, new_lost) | `backlinks/backlinks/live`, 100 rows, one per domain | $0.023 | 7 days per domain |
| Referring domains / anchors | `backlinks/referring_domains/live`, `backlinks/anchors/live`, 100 rows | $0.023 | 7 days per domain |
| Link intersect (`report: intersect`, up to 3 rivals) | `backlinks/domain_intersection/live`, excluding the audited site | $0.023 | 7 days per rival set |
| Broken backlinks (`report: broken`, one rival) | `backlinks/backlinks/live` filtered to `is_broken`, one per linking domain; up to 25 dead pages re-checked and 10 Wayback titles (free) | $0.023 | 7 days per rival |
| Compare up to 200 domains (`report: bulk`, `targets`) | `backlinks/bulk_ranks/live` + `backlinks/bulk_referring_domains/live` + `dataforseo_labs/google/bulk_traffic_estimation/live` | $0.024 + $0.000036 a domain (each links call), $0.01 + $0.0001 a domain (traffic); about $0.08 for 200 | 7 days per market and list; a call that fails is refunded and the list is fetched again next time |

## Keyword library (free)

Every keyword row a paid lookup returns is saved to `keyword_facts` (market, keyword, volume, CPC, difficulty,
competition, intent; no owner, no site). `mode: "library"` searches it for free, and keyword metrics answers from it
first, paying only for keywords not seen in 30 days. Facts older than a year are pruned.

Owners can also turn on **Share search terms anonymously** (Account). Their sites' Search Console queries then go to
`search_term_pool`, keyed by a SHA-256 of the host and of the owner's email. Branded queries, queries with an email,
link or 4+ digit number, and queries under 20 impressions are left out. A query shows in the library only once 3
different sites report it. Turning sharing off, or deleting the account, removes every row the owner shared, and rows
expire after 90 days.

Each keyword row has search volume, difficulty, CPC, competition and intent. A
ranked lookup for another domain also returns `gap`: their top-20 keywords where the
audited site ranks lower or not at all (the site's own ranked keywords are one more
cached lookup). A property test checks every gap row is in the rival's top 20 and
beats the site's position.

## Competitor tools for agents

These API routes and MCP tools give an agent what competitor research needs:

- `POST /v1/audits/{id}/keyword-gap` and MCP `keyword_gap`: send up to 5 competitor
  domains. Their top-20 keywords where the site ranks lower or not at all are merged
  into one list, sorted by how many competitors rank for each. Branded terms of every
  domain are removed (any keyword containing a domain's name, such as "rival" for
  rival.com). `groups` splits the list by intent, and `competitors` gives each
  domain's estimated organic traffic and keyword count. Each domain counts as one
  ranked lookup, the site included.
- `POST /v1/audits/{id}/competitors` and MCP `find_competitors`: lists the domains
  that recur in the results already stored for the site's tracked keywords, at no
  cost. If that finds fewer than 3, one competitor-domains lookup runs instead.
  `source: "stored"` never spends.
- `POST /v1/audits/{id}/keyword-metrics` and MCP `keyword_metrics`: returns volume,
  CPC, difficulty and intent, plus `clickValue` (volume times CPC), for sizing
  "X vs Y" and "X for Y" pages.
- `POST /v1/audits/{id}/serp-results` and MCP `serp_results`: returns one term's top
  10, the site's position, AI Overview sources and result features.
- `GET`/`POST /v1/audits/{id}/competitor-playbook` and MCP `competitor_playbook`:
  returns the competitor playbook from a Top Pages CSV (see
  [competitor-playbook.md](competitor-playbook.md)). This makes no data calls.

The ranked lookup also returns `size`, the domain's estimated organic traffic and
keyword count.

## Traffic estimate (`mode: "traffic"`)

The panel's "A site's traffic estimate (all sources)" lookup, `mode: "traffic"` on
`keyword-research`, and the MCP `keyword_research` tool join every traffic signal
we can get without clickstream data. Every figure is labelled an estimate except
the audited site's own Search Console and analytics numbers.

| Source | What it gives | Cost | Switch |
| --- | --- | --- | --- |
| DataForSEO domain overview (above) | modelled Google visits a month, 12+ months of history, year-on-year change | the overview call, $0.0213, cached 14 days | `DATAFORSEO_LOGIN`/`PASSWORD` |
| The audited site's Search Console | measured clicks a month, used to calibrate the model | free | Google connected |
| The audited site's GA4 or privacy analytics | measured visits from AI assistants (ChatGPT, Perplexity, Gemini, Copilot, Claude) | free | analytics connected |
| Tranco (`tranco-list.eu/api/ranks/domain`) | research top-sites rank and its 30-day move | free, cached 7 days | on; `TRAFFIC_TRANCO=false` turns it off |
| Cloudflare Radar (`radar/ranking/domain`) | exact rank in the top 100, else a bucket (top 1,000 ... top 1M) | free, cached 7 days | `CLOUDFLARE_RADAR_TOKEN` (an API token with Radar read) |
| DataForSEO bulk traffic (`compare`, up to 20 domains) | the same model for every domain in one call, side by side; rivals are calibrated like the main figure | $0.01 + $0.0001 a domain, cached 14 days per list | `DATAFORSEO_LOGIN`/`PASSWORD` |

The model's number gets a x/÷2 band and "low" confidence. When the audited site
has Search Console clicks, its measured clicks are compared with the model's figure
for the same site (one more cached overview call). For a rival, the model's number
is scaled by that ratio (clamped to 0.2x-5x), the band narrows to x/÷1.5 and the
confidence rises to "medium". For the audited site itself the ratio is shown so
the owner can read other sites' figures with it in mind. Each source reports
`used`, `none`, `off`, `capped` (the monthly allowance is spent) or `failed`, and
the free ranks still answer when the paid call is off or capped. Chrome UX Report
popularity ranks live only in BigQuery, so they are not used.
Code: `shared/traffic-estimate.js`, `worker/lib/traffic-estimate.js`.

Unpaid owners get a 402. Without `DATAFORSEO_LOGIN`/`DATAFORSEO_PASSWORD` the panel
stays hidden and the API answers 503. Set `PAID_RESEARCH=false` to turn it off.
Code: `shared/research-data.js` (parsers), `worker/lib/paid-research.js`,
`worker/routes/research.js`.
