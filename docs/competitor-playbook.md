# Competitor playbook and content calendar

Shows where a competitor's search traffic comes from, which of their topics the customer has no page for, and a weekly calendar of pages to publish. Paid reports only; the teaser shows counts.

## Sources (no monthly data subscriptions)

- **Competitor sitemaps.** Every audit with competitor URLs reads each competitor's robots.txt and sitemaps (up to 5,000 URLs, 25 sitemaps, 45 seconds per competitor). Priorities are estimated from page type and pattern size, and `lastmod` gives "added in 12 months" per group.
- **Top Pages export.** The report's Insights tab accepts an Ahrefs or Semrush Top Pages CSV (UTF-8 or Ahrefs' UTF-16 tab-separated). Traffic, referring domains, top keyword and SERP title then drive the shares and priorities. Stored in R2 at `competitor-playbooks/<reportId>.json`; deleted with the report and with the account.

## What it computes (`shared/competitor-playbook.js`)

- Page type per URL (glossary, comparison, alternatives, integration, template, free tool, location, use case, guide, blog, docs, customer story, product, utility).
- Page groups by first directory: pages, share of traffic, share with no referring domains, programmatic (25+ pages).
- Topic match against the customer's sitemap and audited pages: covered, partial or missing.
- Gaps ranked by competitor traffic (or estimate), boosted when several competitors cover a topic; calendar from the next Monday, 3 a week by default, exported as CSV or .ics.

## Asset links

Links to CDN or asset subdomains (`cdn.`, `assets.`, `static.`, `images.` …) and to image, font, script and style files are not backlinks. They are left out of Common Crawl backlink counts (`assetLinks` per domain file), imported backlink audits and Top Pages exports.
