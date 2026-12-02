# Market, competitors and distribution

This file condenses the research, growth and planning notes that used to live in
`docs/research/`, `docs/growth/`, `docs/plans/`, `docs/brainstorms/` and `specs/`
(removed 2026-12-01; the full originals are in git history before that date).
It keeps only what still helps sell the product: who it is for, who it competes
with, what is still missing, and where to get listed.

## Positioning

> A proof-first SEO repair tool that audits a site like a browser, proves what is
> broken, drafts the fix, and reruns the check to prove the fix worked.

- Own proof-to-repair for one site. Do not try to beat Ahrefs or Semrush on data.
- Never claim: rankings, traffic, indexing, revenue or AI-citation guarantees; live
  AI-engine sampling or citation monitoring; a finished 50,000-page rendered crawl;
  replacing Ahrefs or Semrush; our own backlink or keyword-volume database.
- Outside the product's identity: backlink exchanges, AI article autopilot,
  scraping private CMS admin pages, unapproved site changes.

## Ideal customer (untested)

JavaScript-heavy SaaS founders (Next.js, React, Framer sites) whose sites get
"missing content" findings from static crawlers and who want proven fixes instead
of audit noise.

A seven-day founder-led test was prepared in August 2026 but **never started**
(no invitation was sent). Gates: at least 10 `/check` visits from invited
prospects, 3 completed checks, 1 private-access request and 1 Fix Pack
conversation. Keep the customer definition if at least one prospect checks their own URL and
then asks for access or a Fix Pack. Drop it if prospects say "scores are noise" or
"I already use X".

Prepared prospect list (check the founder's name and contact on each site before
sending): dub.co, linear.app, retool.com, beehiiv.com, langfuse.com, loops.so,
cal.com, resend.com, plane.so, formbricks.com, novu.co, paddle.com, buttondown.com,
mem0.ai, docsbot.ai, vapi.ai, helicone.ai, highlight.io, super.so. Write invitations
only from someone the founder knows or through each site's public contact page.

## Competitors

Facts as fetched in 2026. Recheck them before quoting. Several are already quoted
with links on the public pages in `worker/routes/pages.js`.

| Product | What it sells | Price seen | Where we win | Where they win |
| --- | --- | --- | --- | --- |
| [Zaatar.ai](https://zaatar.ai) | Weekly audits, articles and technical fixes opened as **GitHub PRs** for approval | $59 / $159 / $419 a month | Rendered before/after proof and a rerun receipt; Zaatar only confirms a re-crawl parsed | Ships the fix as a PR; we stop at the brief |
| [CrawlRaven](https://crawlraven.com) | AI search readiness faults ranked by Search Console and GA4 traffic (OAuth, daily sync) | tiered | Fix generation and proof | One-click GSC and GA4 connection; we need a CSV |
| [Okara](https://okara.ai) | "AI CMO": SEO, GEO, Reddit, social agents, CMS fixes, GitHub PRs | self-serve | Depth and proof on one job | Breadth, integrations, daily agents |
| [Ahrefs](https://ahrefs.com) | Data suite, Site Audit (170+ issues), Patches, Brand Radar, MCP, Agent A | from free | Simple path for founders; proof discipline | Data scale; free verified-site entry |
| [Outrank](https://www.outrank.so) | 30 auto-published articles a month, backlink exchange, free tools builder | $99 a month; tools $199 a month | Trust; no content farm | Simple "growth on autopilot" promise |
| [SEOitis](https://www.seoitis.com) | Measure AI visibility, find gaps, write, publish, re-measure | $89 to $739 a month | Narrower, provable claims | Published methodology and trust page; full pipeline |
| [Mod Op GEO](https://geo.modop.ai) | Free no-signup AI visibility audit, 25-factor GEO score, "The GEO 50" benchmark | free, then agency | Self-serve fixes after the report | Press and a free lead magnet |
| [Juma.ai](https://geo.juma.ai) | Free GEO audit, open 10-dimension methodology, MCP tool | free | Fixes and reruns | MCP distribution, open methodology |
| [Otterly.ai](https://otterly.ai), [Peec AI](https://peec.ai) | AI citation tracking across engines | $29 a month; $80 a month | We are the complement: fix what trackers flag | Monitoring, funding (Peec $29M) |
| [Veuno](https://www.veuno.com/ai-visibility-checker) | Free AI visibility checker | free | Proof and fixes | Free top-of-funnel |

Trackers (Otterly, Peec, Profound) are partners, not rivals: use "pair it with your
tracker" wording so their users see us as the fix step.

The getaisearchscore.com study (441 domains, r=0.009 between its technical score
and Perplexity citations) is answered on `/ai-answer-readiness`. Readiness is the
floor, not a citation predictor.

## Product gaps competitors expose

In priority order. None of these is built as of 2026-12-01.

1. **Fix delivered as a GitHub pull request the owner approves**, then a rerun
   receipt after merge (Zaatar, Okara). This is the biggest gap in what we sell.
2. **Search Console and GA4 connection by OAuth** instead of CSV import (CrawlRaven).
   Short of that, make CSV import painless: paste, drag and drop, column mapping.
3. **CMS writes** (WordPress, Webflow, Shopify) behind explicit approval.
4. **Recurring subscription checkout** for monitoring, the repair agent, agency
   workspaces and the growth add-on (plans have existed since June 2026).
5. Explain which AI crawlers matter on readiness pages: the search and citation set
   (`OAI-SearchBot`, `ChatGPT-User`, `Claude-SearchBot`, `Claude-User`,
   `PerplexityBot`) versus training-only crawlers (`GPTBot`, `ClaudeBot`,
   `Google-Extended`).
6. An MCP server exposing the audit (Juma, Ahrefs). Shipped December 2026 at `/mcp`.
7. Signed-in app polish on the v2 design tokens (dashboard, report, billing,
   emails, empty and error states) and a performance budget in CI. This was batch 2
   of the October 2026 design benchmark; batch 1 shipped.

Package ladder from the original model: Free proof check, then a Repair Report,
Repair Agent (weekly reruns, queue, assisted fixes), Growth Add-On, Agency/API
(white label, domains, API, webhooks), Data Companion (Ahrefs, Semrush and GSC
imports), and the one-off Fix Pack.

## Distribution checklist

None of this has been done yet except the GeoIndex form (submitted 2026-08-11,
pending review). Every listing is manual: the account owner submits by hand.

**Listing copy:** "SEO Fix Kit is a proof-backed SEO repair tool for sites that need
clear fixes, not generic audit homework." Link `/check` (free, no account),
`/demo`, `/methodology` and `/packages`. Fix Pack: one proof-backed repair pass on
one report plus one rerun, $99 one-time, no ranking or traffic guarantee.

**Directories (free unless noted):**

- [AlternativeTo](https://alternativeto.net/faq/): verify email, then use "Suggest new application"
- [SaaSHub](https://saashub.com/submit)
- [G2](https://www.g2.com/products/new) (LinkedIn or business email), [Capterra](https://www.capterra.com/vendors/) and GetApp through one [G2 Digital Markets](https://app.g2digitalmarkets.com/login) account
- [SaaS Hive](https://saashive.com/join-as-founder)
- [Directree](https://www.directree.io/submit): do-follow link once verified
- [SEO Tech List](https://seotechlist.com/submit-seo-tool): free Community plan, 2 to 6 week queue; Premium is $39
- [Peplio](https://peplio.com/free-seo-tools/): email info@peplio.com, list the free `/check` tool
- [GeoIndex](https://www.geodes.ai/geo-index-listing): submitted, pending review
- Product Hunt: a launch is a founder decision
- Optional, lower fit: Crunchbase, StackShare. Trustpilot only once there are real reviews. Skip SourceForge (open source only).
- Paid: StartupSubmit ($99 to $299 for 60 to 220 directories)

**GitHub awesome lists (fork and open a PR):** `Suganthan-Mohanadasan/awesome-seo-tools`
(wants a proven track record), `best-of-ai/awesome-ai-seo`, `deeflect/awesome-geo`,
`raghav453/awesome-ai-seo-geo-tools`, `trakkr-aisearch/awesome-geo`, `tentenco/awesome-geo`.

**"Best AI SEO / GEO tools" listicles to pitch** (August 2026; offer a tool to
review, not a guest post):

- thatmarketingbuddy.com/best/ai-search-visibility-tools: hello@thatmarketingbuddy.com (business-domain sender)
- seowebster.com/blog/best-ai-visibility-tools-2026: contact@seowebster.com
- zeroclicklabs.ai/best-ai-visibility-tools: hello@zeroclicklabs.ai
- crowdreply.io/blog/best-ai-visibility-tools: support@crowdreply.io
- memeburn.com/best-ai-seo-tools: info@memeburn.com
- shadow.inc/resources/best-geo-ai-visibility-tools-2026: hello@shadow.inc
- citeme.io AI visibility tools ranking: contact@citeme.fr
- get-ryze.ai/blog/9-best-ai-seo-audit-tools-for-2026: hello@get-ryze.ai
- unite.ai/seo-tools: contact form (no guest posts)
- onelittleweb.com/top-tools/best-ai-seo-tools, therankmasters.com/insights/ai-content/best-ai-seo-tools, superlines.io, writesonic.com, dageno.ai, distribb.io, prismic.io/blog/best-geo-tools, geoready.dev: contact form or author LinkedIn

**Search engines (owner steps, still open):** add `https://seofixkit.com` to Google
Search Console and Bing Webmaster Tools (DNS TXT at Porkbun), submit
`/sitemap.xml`, and request indexing for each sitemap URL. IndexNow is already wired.
