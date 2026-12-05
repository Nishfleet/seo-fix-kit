# Keyword and backlink research (pay per call)

The report's "Keyword and link research" panel, `POST /v1/audits/{id}/keyword-research`,
`POST /v1/audits/{id}/backlink-depth` and the MCP tools `keyword_research` and
`backlink_history` look up data on demand from DataForSEO, paid per call from the
plan's monthly data allowance (`shared/spend-budget.js`) and inside the daily
ceiling. There is no subscription and no bulk purchase. We still don't try to
match Ahrefs or Semrush on whole-web size (`docs/market.md`): these lookups narrow
the gap for the keywords and domains a customer actually asks about.

| Lookup | DataForSEO endpoint | Counted cost | Cached (shared by all customers) |
| --- | --- | --- | --- |
| Keywords related to a seed (100) | `dataforseo_labs/google/related_keywords/live` | $0.024 | 30 days per market and seed |
| Keywords a domain ranks for (100) | `dataforseo_labs/google/ranked_keywords/live` | $0.024 | 14 days per market and domain |
| Backlink summary | `backlinks/summary/live` | $0.025 | 7 days per domain |
| 12-month backlink history | `backlinks/history/live` | $0.025 | 30 days per domain |

Each keyword row has search volume, difficulty, CPC, competition and intent. A
ranked lookup for another domain also returns `gap`: their top-20 keywords where the
audited site ranks lower or not at all (the site's own ranked keywords are one more
cached lookup). A property test checks every gap row is in the rival's top 20 and
beats the site's position.

Unpaid owners get a 402. Without `DATAFORSEO_LOGIN`/`DATAFORSEO_PASSWORD` the panel
stays hidden and the API answers 503. Set `PAID_RESEARCH=false` to turn it off.
Code: `shared/research-data.js` (parsers), `worker/lib/paid-research.js`,
`worker/routes/research.js`.
