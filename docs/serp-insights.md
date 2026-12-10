# Google results insights

Every rank check already reads one Google results page per tracked keyword (serper.dev or
DataForSEO, inside the plan's data allowance). Besides the organic top 10, that same page
says what else Google showed. We keep it in `serp_snapshots.features_json` and build every
insight below from saved pages, so nothing here costs a data call.

| Insight | How it is worked out |
| --- | --- |
| Result features per keyword | AI Overview, featured snippet (and who owns it), People also ask, videos, local pack, shopping, top stories, images, forums, ads, knowledge panel |
| AI Overview placement | Top of the page, among the first five results, or lower. DataForSEO gives the real order; serper.dev order is estimated and flagged |
| Above the fold | Estimated pixels of blocks above your result against a 620 px desktop results area |
| Unanswered People also ask | Questions shown for a keyword your page ranks for, with no heading (60% of words) or sentence (85%) on that page answering it |
| Wrong page ranking | Another crawled page matches the keyword in title, H1 and URL clearly better (score 4+ of 7, 2+ ahead) than the page Google ranks |
| Rank check vs Search Console | Each tracked keyword's checked position against its impression-weighted Search Console average. A gap of 3+ places (outside the top 10 both count as agreeing) says which way it disagrees, and a different top page is flagged |
| Page switches | Google ranked two or more of your URLs for one keyword over the last 180 days |
| Share of voice | Clicks you would get at each position (CTR curve x monthly searches, or equal weights without volumes) as a share of all top 10 clicks, against named competitors, weekly trend |
| Competitors found in results | Other domains with the most click-weighted visibility on 2+ of your keywords; big platforms (Wikipedia, Reddit, YouTube...) left out |
| Keyword groups | Your own tags (up to 5 a keyword, set one at a time, in bulk, on add or from a Tags/Group/Labels import column) plus automatic rule groups (`rank_tag_rules`: contains, regex, ranking URL path, position band, volume at least; applied at read time in `keywordGroups`, marked `automatic`), with keywords, top 3, top 10, average position, searches and share |
| Topic clusters | Each cluster forms around its biggest keyword and takes keywords whose top 10 share 3+ URLs with it (up to 50), so near-matches never chain unrelated topics together: Google treats them as one topic, so one page can rank for all |
| Rank alerts | After each audit and each daily check, `rankMoves` and `rankDrops` compare each keyword with its check before. Falls by the site's threshold (default 3), leaving a band (default top 3 and top 10, `left`) send `rank.dropped` (Google drops also carry `google_update`, the newest Google update overlapping the last 7 days, and `google_updates`, every overlapping one, which the email names too; Bing and Yahoo drops carry none); rises by the threshold and entering a band send `rank.improved`; a different ranking page sends `rank.page_changed`. One email to the owner (unless they stopped audit emails) covers all of them. Rules live in `rank_alert_rules` (`drop_by`, `notify_gains`, `bands`, `notify_pages`), set in the panel, `PUT /v1/audits/{id}/serp-insights` or MCP `serp_settings` |
| Turbulence | Each day, for every keyword any customer re-checked, how far the top 10 URLs moved since its previous check (0 calm, 10 fully reshuffled), averaged per market; only shown for days with 5+ keywords |

Routes: `GET/PUT /api/reports/:id/serp-insights` (signed-in app), `GET/PUT /v1/audits/:id/serp-insights`
(API key), `GET /v1/audits/:id/tag-rules`, MCP tools `serp_insights`, `serp_settings`, `tag_keywords`, `list_tag_rules` and `set_tag_rule`.

Reuse: `worker/lib/serp-snapshots.js` `readSerpSnapshots(env, owner, site, { days, market })`
returns `{ keyword, market, checkedAt, position, url, results, aiSources, features }` rows, and
`shared/serp-features.js` parses and unpacks `features` (`questions`, `related`, `snippet`,
`videos`, `local`, `layout`). Keep these shapes stable: AI visibility work reads them.
