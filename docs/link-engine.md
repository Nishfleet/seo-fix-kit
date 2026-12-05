# Link engine: one ranked list of sites to ask for a link

Link building is mostly a data join. For the site of a finished audit, the link
engine joins every link signal the account has and ranks the sites worth asking:

| Signal | Source | Stored in |
| --- | --- | --- |
| Links to your competitors, not to you | Common Crawl web graph ([link-graph.md](link-graph.md)) | the report's `linkProfile.linkGap` |
| Ranks in Google for your tracked keywords | Each results page rank tracking reads ([rank-tracking.md](rank-tracking.md)) | `serp_snapshots` |
| Cited by Google AI Overviews for your keywords | Same results pages (DataForSEO) | `serp_snapshots.ai_sources_json` |
| Cited by ChatGPT, Claude, Perplexity, Gemini for your buyers' questions | AI visibility tracker samples, last 45 days | `ai_visibility_samples` |
| Already links to you | Link graph refs, page backlinks, imported or Bing backlinks, server log referrers | report and `log_signals` |
| Already asked | Outreach the customer records | `outreach_prospects` |

Score (0 to 100): competitor links 30, AI engines citing it 25, your keywords it
ranks for 20 (each capped at three), authority 25. Sites that already link,
search engines, social networks, user-generated platforms and marketplaces are
left out; sites with outreach recorded move to the outreach list. Each row says
why it is there and, when you rank for one of its keywords, which of your pages
to pitch.

Server logs uploaded on a report add three things, kept as counts only (the log
itself is never stored): sites sending visits (live links, left out of the
list), visits from AI answers (ChatGPT, Perplexity, Claude, Gemini, Copilot) and
the pages AI crawlers read most, which are where new links help AI answers most.

Rank tracking keeps every results page it reads, so `serpHistory` shows each
keyword's position over the last 180 days (first versus latest; not in the top
10 counts as 11).

## Where it shows

- `GET /api/reports/{id}/link-opportunities`, `PUT /api/reports/{id}/outreach` (signed in, full report access)
- `GET /v1/audits/{id}/link-opportunities`, `PUT /v1/audits/{id}/outreach` (API key; without a paid plan the GET returns counts only)
- MCP tools `link_opportunities` and `record_outreach`

Nothing here makes new paid calls: it reuses data the plan's existing caps
already paid for.
