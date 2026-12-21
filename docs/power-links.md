# Power pages to almost pages: internal links

Internal links from the pages that hold the most authority to the pages that
are close to page one. Shown in the report panel **Lift pages that are almost
on page one**, the API (`GET /v1/audits/{id}/power-links`) and the MCP tool
`get_power_links`. Applied through the CMS fix preview, apply and undo flow.
No paid data and no new data source: it reads the saved report and fetches the
power pages once.

## Inputs

- **Power pages**: `report.pageSummaries[].inlinks` (internal links found by
  the audit crawl), plus 5 points for each live backlink in
  `report.backlinkAudit.rows` (imported or Bing Webmaster rows). Noindex and
  non-2xx pages are left out. The top 8 are used.
- **Almost pages**: Search Console rows saved with the audit
  (`report.keywordRankAudit.rows`, falling back to
  `report.searchOpportunities.strikingDistance`). A page's position is the one
  in `report.searchPerformance.pages` when present, otherwise the
  impression-weighted average of its rows. Positions 5 to 15 count.
- **Anchor**: the page's top search by clicks, then impressions. Brand searches
  (`isBrandQuery`) and searches over 100 characters are skipped.

## Rules

1. Each power page is fetched live (`fetchLiveHtml`, private addresses refused).
   Pages that fail to load are left out and marked `read: false`.
2. A pair is skipped when the source is the target, or when the source already
   links to it (any link on the live page, or an edge in the saved crawl graph).
3. Caps: 3 links per target, 5 per source page, 20 per call. Targets with the
   most impressions go first; power pages in score order.
4. Spot, from the page's main content (`<main>`, else `<article>`, else the body
   without header, nav, footer and aside): `mention` when a paragraph already
   contains the search as plain text, `related` for the paragraph sharing the
   most content words, otherwise `end`.

## Applying

Each suggestion carries an op for the CMS fix flow:
`{ pageUrl, key: "link:<target>", value: "Read more about [anchor].", issueIds: ["link-internal"] }`.

A link value with words outside one `[anchor]` is a sentence
(`parseLinkValue` in `shared/fix-apply/ops.js`). `setContentLinks` first links
the anchor where the content already says it. If it doesn't, it adds the
sentence as its own paragraph (a `wp:paragraph` block on block-editor content)
after the paragraph sharing the most words, or at the end. The added link
carries `data-seofixkit-link="added"`, so undo (`unlinkTarget`) removes the whole
paragraph and restores the content byte for byte. A plain anchor value keeps
the old behaviour: it links an existing mention or fails.

Internal link ops are written by the WordPress connector; other CMSs list them
under hand edits in the preview. Guarded by `test/power-links.test.mjs`.
