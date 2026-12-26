# SEO Fix Kit

SEO Fix Kit is a proof-backed SEO repair tool for sites that need clear fixes, not generic audit homework.

The public homepage explains the product and opens the private beta. Visitors can request a secure one-use email link or check one public page anonymously before requesting access; full multi-page audits stay inside the private beta. Plans and prices are on `/pricing` (`/packages` permanently redirects there), and common account URLs such as `/login` and `/signup` lead to the sign-in screen at `/beta`.

It is not trying to replace Ahrefs or Semrush keyword and backlink databases. The first wedge is narrower and sharper:

> Tell me what is wrong with my site, prove it, and generate the fix.

## What is live in this repo

- Rendered-page audit powered by Cloudflare Browser Run in the Worker (emulated by `cf dev` locally); the offline audit smoke tests use Playwright.
- Static HTML vs rendered DOM comparison.
- Evidence-backed findings.
- Self-serve crawl-depth tiers up to 1,000 pages per queued audit, with per-page scores and page proof.
- High-scale crawl inventory from robots.txt and sitemaps, discovering up to 50,000 sitemap URLs while keeping rendered repair proof separate.
- Separate large rendered crawl jobs for 50,000-page targets (early access), with 1,000-page batches, stored frontier/proof/retry state, merge-readiness gates, and scale-readiness repair actions. Batches render in the background: a 15-minute worker runs up to three crawls side by side, one browser each with the crawl's parallel-tab setting (default 4), and renders at most 2,000 pages per 15-minute worker tick across all jobs (roughly 190,000 pages/day at most; a single crawl at typical render times clears about 600 pages a tick, so a 50,000-page frontier takes about a day). It is still a staged plan, never sold as completed 50K rendered validation until every batch has proof.
- Crawl intelligence from rendered proof, including internal link graph depth, low-inbound pages, sitemap-sample orphan candidates, duplicate titles/descriptions/H1s, near-duplicate content, parameterized internal URLs, and keyword-cannibalization heuristics.
- Audit history deltas for saved reruns, showing fixed, new, and still-open proven issues against the previous report for the same host.
- Technical validation pack for broken links, redirecting internal links, broken images, canonical reachability, hreflang mistakes, invalid JSON-LD, HTTPS/HSTS, large assets, and slow rendered loads.
- PageSpeed Insights / Lighthouse performance proof for public URLs, with mobile score, Core Web Vitals lab metrics, top opportunities, and repair-ready findings.
- Browser resource-waterfall proof from rendered scans, with request counts, observed transfer size, slow/heavy/render-blocking resource evidence, and repair actions.
- Self-serve competitor benchmarking for up to five public competitor homepages, with competitor-backed repair gaps added to reports and briefs.
- Self-serve backlink import audit and import-history tables for supplied rows, with live/lost link proof, risky source signals, broken target checks, anchor concentration flags, and repair actions.
- Self-serve local SEO audit for supplied business details, Google Business Profile URL, local keywords, and citation URLs, with NAP, LocalBusiness schema, citation consistency, and repair actions.
- Self-serve keyword/rank import audit and trend-history tables for supplied Search Console or rank-tracker rows, with low-CTR, page-two, zero-click, decline, cannibalization, intent-match, and uncrawled landing-page repair actions; keyword volume imports have a storage path but no live provider yet.
- Rendered WordPress and ecommerce platform audit for detected stores/CMS pages, with Product schema, BreadcrumbList schema, faceted/variant URLs, WordPress archive links, and plugin resource repair actions.
- AI Answer Readiness / SEO-GEO readiness checks derived from rendered content depth, helpful schema, canonical/internal-link clarity, question-led structure, sitemap context (including whether `lastmod` dates can be trusted), text that needs JavaScript (raw HTML vs rendered, since most AI crawlers skip JavaScript), superlative claims with no fact behind them, answer-first leads, Search Console queries a page ranks for but never answers (fan-out coverage), one brand name across titles and Organization schema, article bylines, dates, staleness and sources, plan prices that disagree with the pricing page, Offer schema on pricing pages, AI crawler access (15 search, answer and training bots in robots.txt, key sections such as /blog/ and /docs/, docs./blog. subdomains, and CDN or firewall blocks seen when the homepage is fetched with AI crawler user agents), and optional `/llms.txt` reachability; several of these checks follow the MIT-licensed [openaeo](https://github.com/wespreadjam/openaeo) site checklist; when Search Console or rank-tracker rows are imported, readiness faults are ranked by the clicks and impressions on the affected pages; no live AI-engine sampling or citation monitoring.
- Checks and paid playbooks adapted from the MIT-licensed [seo-skills](https://github.com/Illyism/seo-skills) by Ilias Ism: every skill a crawler can verify runs as an audit check (titles, openings, AI-style boilerplate, headings, tables, images, video schema, soft 404s, JavaScript-only pricing, and sitewide menu links that need JavaScript, point at noindex pages or skip the pricing page), and the writing, outreach and site-change skills ship as sections of `GROWTH-PLAYBOOK.md` in the paid fix files (including post refresh plans, a domain and URL move kit with a redirect checker, and scraper protection that keeps search and AI answer crawlers allowed).
- Draft-only growth opportunities from verified keyword, competitor, AI-readiness, and crawl gaps; no article-volume autopilot, auto-publishing, or ranking promises.
- False-positive guard section for static-vs-rendered mismatches.
- Generated fix snippets for common SEO repairs (proposed markup the engine builds, never a quote observed on the page).
- Copyable developer repair brief with priority, effort, proof, acceptance checks, and snippets.
- Persistent repair queue records for saved reports, with proof snapshots, acceptance checks, status, action mode, rerun state, and approval-safe agent action records.
- Report-level repair agent board with status filters, teammate assignment, notes, safe draft actions, approval/ignore controls, and no external publishing side effects.
- Private implementation packs for owner-approved repair actions, with source proof, approved change text, mode-specific handoff steps, acceptance checks, rollback notes, and rerun-proof instructions.
- Private repair proof receipts after fixed rerun proof, connecting the original issue, approved/applied change, and same-host rerun report without claiming SEOFixKit published or guaranteed the repair.
- Account-level repair agent feed that ranks open repairs, drafted actions awaiting approval, applied repairs needing rerun proof, and monitor regressions across recent reports.
- Repair proposal records seeded when a saved report is viewed, owner-approvable before purchase, and attached to a fix request when checkout starts, with execution modes, delivery state, final rerun proof references, and protected retention for paid proof.
- Server-owned offer catalog and entitlement scaffolding for Pro, Repair Sprint, SEO/GEO Repair Agent, and Agency Workspace. Pro has a config-gated Dodo subscription checkout path; Repair Sprint has a config-gated Dodo one-time checkout path for approved proposal queues; Agency Workspace has a config-gated Dodo subscription checkout path (`DODO_SEOFIXKIT_PRODUCT_AGENCY_ID`) whose entitlement unlocks branded reports, report domains, the audit widget and fix files on every report; Repair Agent checkout is not live yet.
- Teaser reports, off until `SEOFIXKIT_TEASER_REPORTS=true`: an account without a plan or a Fix Pack for that report sees the real score, problem counts by severity and by area (indexing, speed, search snippets and so on) and how much fixing them could raise the score, but not the problem titles, pages, evidence or fixes. The lock is applied on the server to the report API, the `/v1` report endpoints, the repair queue, shares, PDFs, audit emails and the free page check. Pro or Agency Workspace unlock every report; a Fix Pack unlocks its own report.
- Public plans on `/pricing` and the home page (`worker/lib/plan-pricing.js`, served at `/api/public-pricing`): the free audit, then the Fix Pack, Pro and Agency Workspace, each listed only when its Dodo product ID is set. Prices are read from the Dodo product (cached for an hour), so a price change in Dodo shows on the site without a code change. If Dodo can't be reached, the Fix Pack falls back to $99 until 30 days after `SEOFIXKIT_LAUNCH_DATE` and $299 after; a subscription shows "Price shown at checkout". Copy follows `SEOFIXKIT_TEASER_REPORTS`: with it on, nothing says audits are free during the beta.
- Early-bird Fix Pack offer, shown only once `SEOFIXKIT_LAUNCH_DATE` (YYYY-MM-DD) is set: for 30 days from that date the pricing page, the report and the teaser show $99 against the regular $299 (save 67%) with the real last day of the offer, and only while the price on show is $99. The Dodo price is still the price charged, so it must be raised to $299 in Dodo when the 30 days end; the site then shows $299 on its own (`shared/early-bird.js`). Launch is set to 2026-12-14 in `cloudflare.config.ts`, so the offer runs to 2027-01-12 and the Dodo price goes to $299 on 2027-01-13.
- Founder-friendly React interface.
- Cloudflare Worker target using Workers Static Assets and Browser Run.
- Locked private-beta homepage with `/api/waitlist` and `/api/access/request` backed by D1.
- First-party private-beta funnel instrumentation in D1 `access_events` with ordered steps `beta_view`, `beta_input`, `beta_submit`, `access_requested`, `access_link_sent`, `access_link_verified`, `session_created`, `audit_started`; `GET /admin/funnel` (admin token) returns per-step counts and conversion percentages for any 1-90 day window, and `POST /api/access/track` records a rate-limited client-side beacon so the homepage `beta_view` / `beta_input` events reach storage without any third-party analytics.
- Public anonymous one-page URL check at `/check` and `POST /api/public-check`: real browser rendering of one public page, static-vs-rendered proof, guarded false positives, actionable findings when present, per-network and per-site rate limits with hashed, short-lived counters, no stored report, and a handoff into a free account with no ranking promise.
- Public `/demo`, `/methodology`, `/pricing`, and `/proof` pages showing the proof loop, limits, plans and prices, and a real before/after repair receipt (founder-owned Tiny Studio portfolio: 85/7 → 99/2 → 100/0 across the same measurement path, with consent and redaction) before payment.
- Intent-matching public landing pages at `/small-business-seo-audit`, `/rendered-vs-static-seo-audit`, and `/ai-answer-readiness`, plus `/shopify-seo-audit` with problem counts from a real 26-store sample of public Shopify stores (counts only, no store named), each with unique title and meta, a visible FAQ rendered from the same source as FAQPage JSON-LD, truthful SoftwareApplication schema, and links into `/check` and `/demo`; none claim live AI-engine sampling or AI citation monitoring. The rendered-vs-static page frames its proof as AI crawler visibility: Search Engine Journal confirms GPTBot, ClaudeBot, PerplexityBot, and CCBot fetch raw HTML without executing JavaScript, so the raw-HTML side of the rendered-vs-static diff is what those crawlers can see.
- Credential-free IndexNow submission path for Bing (and Bing-derived DuckDuckGo) search coverage: the Worker serves the IndexNow key file at `/{key}.txt` and `/.well-known/{key}.txt` (apex-only, `noindex`), and `npm run submit:indexnow` verifies the key file is live before POSTing the live sitemap URL set to the IndexNow endpoints; the sitemap carries truthful per-page `<lastmod>` freshness hints for all public URLs.
- Hidden `/beta` private audit workbench protected by invite code login or a secure one-use email access link.
- Expiring beta sessions backed by D1 `beta_sessions`.
- Explicit session access modes for invite, self-serve, and founder override sessions.
- Customer workspace summary API and dashboard at `/api/account/summary`.
- Admin-created beta invite codes backed by D1 `beta_invites`; the shared beta password is only a founder override.
- Single-use self-serve access tokens backed by D1 `access_tokens`.
- Site ownership claims backed by D1 `site_claims`; audits over 10 pages, extras and monitoring require a verified host (apex and www count as one site). A standard audit (up to 10 pages, 3/day) runs without verification, and a connected Search Console property or CMS verifies the host automatically, with no DNS step.
- Queued audit jobs backed by D1 `audit_jobs`, with status polling before the private report loads.
- Weekly self-serve audit monitors backed by D1 `audit_schedules`, with dashboard controls to add or pause monitors for verified hosts.
- Self-serve Developer API keys, `/v1/audits` JSON endpoints, project-style verified sites, safe `repair_queue` issue status, separate approved-action implementation-pack and fixed-proof receipt markdown endpoints, and audit/repair-action lifecycle webhooks.
- Saved private report URLs backed by D1 `audit_reports`, tied to the beta owner email and invite where available.
- 30-day report retention with cleanup for expired reports, sessions, and quota buckets.
- Self-serve account deletion (Billing page, `POST /api/account/delete`) that removes the owner's D1 rows and stored R2 report files, keeps paid Fix Pack and subscription records under a random pseudonym with personal fields cleared, and writes a personal-data-free `account-deleted` entry to `admin_audit_log`. Rows the fleet must keep for accounting and tax (a paid Fix Pack, an active subscription) stay, with the email, site, notes and report ids removed. Support completes emailed requests with `POST /admin/account-deletions`, which runs the same code.
- D1-backed abuse controls across access links, login, waitlist, network, session, daily, and target-site audit buckets.
- `/beta/admin` ops dashboard for waitlist, invites, audits, repeated issue patterns, and fix requests.
- Dodo-backed SEO Fix Pack checkout CTA inside reports when real fixes exist.
- Public `/support`, `/terms`, and `/privacy` pages with no ranking guarantees.

## Run locally

Requires Node 22 (`>=22.12`; pinned in `.nvmrc`, so `nvm use` picks it up).
CI and the production deploy both read `.nvmrc`.

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

There is one backend: the Cloudflare Worker in `worker/index.js`. `npm run dev`
applies the D1 migrations to a local database (`npm run db:migrate:local`, i.e.
`cf d1 migrations apply <database id> --local --persist-to .cloudflare/state`),
then runs `cf dev`, which starts Vite with the Cloudflare Vite plugin: the Worker,
its bindings and the React app are served together on `:5173`. `npm start` builds
first and serves the built Worker with `vite preview` on `:4173`, as production does.

Local mode keeps every binding on your machine: D1, R2, the audit queue, and Workers
Assets are simulated under `.cloudflare/state/`, so no Cloudflare account or network
is needed to boot. Put local secrets in `.dev.vars` (gitignored), for example:

```bash
BETA_ACCESS_PASSWORD=local-founder-pass   # invite code for /api/beta/login that works only for founder emails (8+ chars)
SEOFIXKIT_COOKIE_SECRET=any-local-value   # needed for white-label report share cookies
SEOFIXKIT_API_WEBHOOK_SECRET=any-local-value
```

Limits of local mode:

- `BROWSER` (Cloudflare Browser Run) is emulated by a Chromium that the local runtime
  downloads on first use. It needs network access for that download, and Chromium
  refuses to start as root without `--no-sandbox`, so rendered audits and
  `/api/public-check` return 503 when the dev server runs as root (e.g. in a container).
  Everything else works.
- Audits only accept public URLs, so the Worker's own `http://localhost:5173/fixture/...`
  pages cannot be audited locally (the SSRF guard rejects private addresses).
- `EMAIL` (send_email) is simulated locally and never delivers real mail; email
  flows such as `/api/access/request` also need `SEOFIXKIT_EMAIL_FROM` in `.dev.vars`.
- Offline, the local runtime uses placeholder `request.cf` data (country, colo).
- Cron triggers do not fire on their own; run one from Local Explorer at
  `http://localhost:5173/cdn-cgi/local/explorer`.
- `DODO_SEOFIXKIT_ENVIRONMENT` is `live` in `cloudflare.config.ts`; checkout stays
  unconfigured locally unless you add Dodo keys to `.dev.vars` (do not use live keys).

To use a real remote resource (for example Browser Run) during `cf dev`, set
`dev: { remote: true }` on that binding in `cloudflare.config.ts`.

## Check

```bash
npm run lint    # ESLint (flat config, eslint.config.js); CI fails on errors only
npm test        # every *.test.{js,mjs} file, in parallel
npm run check   # npm test + build + performance budget: the protected CI gate
npm run test:e2e  # Playwright, desktop + phone, against the real Worker and database
```

`npm run test:e2e` builds the assets, starts `e2e/server.mjs` (the Worker on Node
with a real SQLite D1 and `.cloudflare/output/v1/workers/default/assets` as its assets) and runs `e2e/*.spec.mjs` on a
desktop and a phone viewport: every sitemap page, the header and phone menu,
the homepage without JavaScript, sign-up by emailed link, every app section,
sign-out, pricing, the free check and the 404 page. CI runs it in the merge queue, in six shards, with traces off. On failure the
HTML report and screenshots are kept as the `playwright-report-<shard>`
artifact, and the failed tests run again with traces on into
`playwright-trace-<shard>`.

A spec that needs a signed-in owner uses `signIn` from `e2e/fixtures.mjs` (or
`finishSignIn` after typing the email itself): it waits for the session, not
for a heading, because "Signing you in…" shows one before the cookie is set.
Run a new or changed spec 20 times before queueing it:
`npx playwright test e2e/<name>.spec.mjs --repeat-each 20`.

`npm run test:budget` (the last step of `npm run check`) fails when a built
file exceeds its gzip budget in `test/build-budget.mjs`: the prerendered
homepage, `/tokens.css`, the entry JS and CSS, the signed-in app bundle and
the 404 page. Raise a budget deliberately in review, never to get CI green.

Design tokens (colour, type, spacing, radius, elevation, motion) live in
`src/design/tokens.css`; shared marketing components in `src/design/site.css`.
The React app imports them directly and the build bundles them into
`/tokens.css` for the Worker-rendered pages, so the two surfaces share one
system. The homepage is prerendered at build time (`server/prerender.mjs`, run by
`vite build` and `cf build` alike) so its content is in the raw HTML.

`npm test` finds test files by name, so a new `*.test.mjs` runs in CI with no
script to register. Run one file with `node --test path/to/file.test.mjs` (add
`--import ./test/cloudflare-workers-hooks.mjs` for code that imports
`cloudflare:workers`). Tests never sleep on the wall clock: webhook timeouts use
`t.mock.timers`, and browser tests use Playwright's `page.clock`.

Formatting uses Prettier (`.prettierrc.json`). `npm run format:check` reports
drift and `npm run format` rewrites files; CI fails on any drift.
`npm run lint:fix` applies ESLint autofixes.

Who the product is for, competitors and the distribution checklist are in `docs/market.md`.

## Cloudflare path

The Worker in `worker/index.js` is the only backend, locally and in production. The deployable path is:

- React UI served by Workers Static Assets from `.cloudflare/output/v1/workers/default/assets`, which `npm run build` and `cf build` write
- Public `/check`, `/demo`, `/methodology`, `/pricing`, `/proof`, `/small-business-seo-audit`, `/rendered-vs-static-seo-audit`, `/ai-answer-readiness`, `/privacy`, `/support`, `/terms`, `/sitemap.xml`, and `/llms.txt` stay served by the Worker/public asset path
- `/api/health` is a shallow public runtime check; `/api/deep-health` is a public-safe readiness check for bindings, D1 schema, Dodo checkout/webhook config, and self-serve repair capabilities without exposing secrets, provider ids, checkout URLs, customer data, or table counts
- `/api/public-check` runs the anonymous one-page URL check for any visitor: one public page rendered in a real browser, proof fields and guarded false positives from the shared audit engine, findings when present, per-network and per-site rate limits with hashed, short-lived counters, and no stored report; `/check` is the indexable public entry page
- `/api/waitlist` handled by `worker/index.js` and stored in D1
- `/admin/summary` powers the private ops dashboard, and `/admin/funnel` returns the ordered private-beta activation funnel (counts and conversion percentages, which are `null` when the window has no page views) for any 1-90 day window
- `/admin/leads.csv` exports waitlist leads when called with the admin export token
- `/admin/invites` creates invite codes for specific emails
- `/admin/beta-session` creates an admin-authorized 30-minute support session without returning raw session tokens. It unlocks no paid features (founder emails keep founder access), and it is recorded in the admin audit log and the account's Activity log, and emailed to the account owner
- `/beta` serves the private workbench with `noindex` and `no-store` headers
- `/api/beta/login` exchanges beta email + invite code for an expiring private session cookie
- `/api/access/request` sends a secure self-serve email access link, and `/api/access/verify` exchanges it for a customer beta session
- `/api/beta/session` checks the current beta session, and `/api/beta/logout` revokes it
- `/api/account/summary` powers the customer workspace dashboard
- `/api/reports` lists every unexpired report for the signed-in owner, newest first, 25 per page with a `cursor` for the next page
- `/api/sites`, `/api/sites/claim`, and `/api/sites/verify` manage DNS TXT / HTTPS file site ownership checks
- `/api/audit` creates a queued job only with a valid beta session; non-founder sessions must verify the target host first (apex/www folded; 1-page Lite checks run unverified with a daily cap); `maxPages` supports self-serve crawl-depth tiers up to 1,000 pages, optional `renderedCrawlTarget` stores a staged 50K/100K rendered-crawl plan, reports include browser resource-waterfall proof, rendered WordPress/ecommerce platform proof, proof-derived AI Answer Readiness / SEO-GEO readiness checks, draft-only growth opportunities, sitemap crawl inventory up to 50,000 discovered URLs, rendered crawl-intelligence proof, and saved-report deltas against the previous same-host audit, optional `competitorUrls` benchmarks up to five public competitor homepages, optional `backlinkRows`/`backlinkCsv` imports backlink rows for live link-audit proof, optional `keywordRows`/`keywordCsv` imports keyword/rank rows for keyword repair proof, and optional `localSeo` checks supplied local business proof
- `/api/audit/jobs/:id` returns queued/running/completed/failed status only to the job owner
- `/api/large-crawls`, `/api/large-crawls/:id`, `/api/large-crawls/:id/retry`, and `/api/large-crawls/:id/merge` power verified-host large rendered crawl jobs with stored frontier, batch progress, retries, previous-crawl metadata, crawl fingerprints, and completion: a crawl is marked completed with a site summary (14 site-wide checks, one CSV per issue, also at `/v1/large-crawls/:id/issues/:issue.csv`) as soon as its last batch renders; `merge` confirms it and is safe to repeat
- Large-crawl renderer endpoints (`/api/large-crawls/:id/batches/claim`, `/api/large-crawls/:id/batches/process`, `/api/large-crawls/:id/batches/:batchId/proof`, and their `/v1` equivalents) are worker-only and require `x-seofixkit-worker-token`; bearer API keys alone can create and inspect jobs, not lease or submit rendered proof. Claim responses include a `proof_token` / `proofToken` tied to that lease; workers must send it back as `proof_token`, `proofToken`, or `x-seofixkit-proof-token` when saving proof.
- `/api/audit/schedules` lists and creates verified-host audit monitors; `/api/audit/schedules/:id` pauses a monitor
- `/api/developer`, `/api/developer/tokens`, and `/api/developer/webhooks` power self-serve API keys and webhook setup for audit and repair-action lifecycle events
- `/mcp` is the MCP server and `/v1/page-check` the keyed one-page check; see [docs/mcp-and-api.md](docs/mcp-and-api.md)
- The 21 agent skills in `plugins/seofixkit/skills` install with `npx skills add seofixkit.com` or, straight from this repo, `npx skills add Nishfleet/seo-fix-kit`
- `/v1/audits`, `/v1/audits/:id`, `/v1/audits/:id/issues`, `/v1/audits/:id/report`, `/v1/audits/:id/repair-actions/:actionId/implementation.md`, `/v1/audits/:id/repair-actions/:actionId/proof.md`, `/v1/large-crawls`, `/v1/large-crawls/:id`, and `/v1/projects` expose bearer-token JSON/API markdown access; audit creation accepts `max_pages`/`maxPages`, `rendered_crawl_target`/`renderedCrawlTarget`, `competitor_urls`/`competitorUrls`, `backlink_rows`/`backlinkRows`, `keyword_rows`/`keywordRows`, and `local_seo`/`localSeo`; issue and report responses include owner-scoped `repair_queue` status without proposed-change text
- `/api/reports/:id` and `/api/reports/:id/brief.md` return saved private reports only to the report owner
- `/api/reports/:id/repair-proposals/:proposalId` lets the report owner approve or dismiss generated repair proposals
- `/api/branding`, `/api/reports/:id/share`, `/api/reports/:id/shares`, and `/api/report-shares/:id` power white-label client report links
- `/api/report-domains` and `/api/report-domains/:id/verify` power self-serve verified report subdomains for white-label client links
- Report-domain verification uses a DNS TXT challenge at `_seofixkit-report-domain.<customer-domain>` before white-label links use that host
- `/api/reports/:id/client.pdf` generates a branded PDF export for the report owner
- `/r/:id` and `/r/:id.pdf` render noindex client-facing web and PDF reports with saved agency branding and optional password protection
- `/api/team`, `/api/team/members`, and `/api/reports/:id/collaboration` power teammate assignees, issue notes, and repair status tracking with beta Agency Workspace limits until paid workspace entitlements are wired
- `/api/reports/:id/repair-queue`, `/api/reports/:id/repair-actions`, `/api/reports/:id/repair-actions/:actionId`, `/api/reports/:id/repair-actions/:actionId/implementation.md`, and `/api/reports/:id/repair-actions/:actionId/proof.md` power private proof-backed queue state, approval-safe action records, owner-approved implementation handoff packs, and fixed-rerun proof receipts
- `/api/beta/fix-request` creates a Dodo checkout session for the one-site SEO Fix Pack when Dodo config is present
- `/api/beta/monitoring-checkout` creates a Dodo checkout session for Pro only when the monitoring subscription product config is present
- `/api/billing/summary` powers the private customer billing portal with Dodo pricing, Fix Pack requests, payment history, staged offer catalog, monitoring checkout state, and truthful subscription state
- `/api/webhooks/dodo` verifies Dodo Standard Webhooks signatures, marks successful Fix Pack payments, and syncs Pro subscription events into offer entitlements
- rendered checks powered by Cloudflare Browser Run through the `BROWSER` binding
- `/llms.txt` and same-URL Markdown for `/` kept truthful to the visible product

Dry-run build:

```bash
npm run cf:dry-run
```

Submit the live sitemap URL set to IndexNow (Bing/Naver/Seznam/Yandex)
once the key-file routes are released; refuses to submit until the key
file is live at both locations:

```bash
npm run submit:indexnow          # real submission
npm run submit:indexnow -- --dry-run   # preview only, no network writes
```

The dry-run runs the stock `cf deploy --dry-run`: cf builds the Worker and
validates `cloudflare.config.ts` without sending any API request.

Apply D1 migrations after creating or changing the waitlist schema:

```bash
cf d1 migrations apply <database id>
```

Migration `0004_audit_usage.sql` adds the private beta quota table. Migration `0005_beta_controls.sql` adds beta sessions, report ownership, target-host indexing, and report expiry. Migration `0006_ops_funnel.sql` adds invite codes, invite-bound ownership, fix requests, and admin audit logging. Migration `0007_fix_pack_checkout.sql` adds Dodo checkout/payment tracking and webhook idempotency. Migration `0008_fix_pack_fulfillment.sql` adds the paid Fix Pack delivery queue and payment notification log. Migration `0009_product_hardening.sql` adds webhook-only payment guardrails, test request separation, due dates, delivery notification state, status events, admin sessions, and ops digests. Migration `0010_self_serve_access.sql` adds self-serve access tokens and explicit beta session access modes. Migration `0011_site_claims.sql` adds DNS TXT / HTTPS file site ownership verification. Migration `0012_audit_jobs.sql` adds queued audit job status records. Migration `0013_audit_schedules.sql` adds weekly audit monitors and links scheduled runs back to audit jobs. Migration `0014_developer_api.sql` adds API keys, webhooks, and delivery logs. Migration `0015_white_label_reports.sql` adds agency branding and client report share links. Migration `0016_team_repair_board.sql` adds teammate assignees and issue-level repair tracking. Migration `0017_competitor_benchmarks.sql` stores queued audit competitor URLs for benchmark reports. Migration `0018_report_domains.sql` adds verified white-label report domains. Migration `0019_backlink_imports.sql` stores queued backlink import rows for link-audit reports. Migration `0020_local_seo_inputs.sql` stores queued local SEO inputs for local proof reports. Migration `0021_keyword_rank_inputs.sql` stores queued keyword/rank import rows for keyword proof reports. Migration `0022_rendered_crawl_targets.sql` stores staged rendered crawl targets for 50K/100K planning. Migration `0023_large_rendered_crawls.sql` adds the separate large-crawl job, batch, frontier, proof, dead-letter, worker-heartbeat, and event tables. Migration `0024_link_keyword_databases.sql` adds backlink import/link-edge tables and keyword rank/volume observation tables. Migration `0025_preserve_paid_fix_pack_reports.sql` preserves paid Fix Pack report proof and records blob deletion failures. Migration `0026_repair_execution.sql` adds repair proposals, approval state, execution mode, delivery state, and proposal events. Migration `0027_offer_entitlements.sql` adds staged offer entitlements and entitlement events. Migration `0028_agent_repair_queue.sql` adds repair queue items and approval-safe repair agent action records. Migration `0029_fix_pack_checkout_repair_target.sql` adds `checkout_repair_json` to store selected repair target metadata on Fix Pack requests.

The protected admin APIs require the `ADMIN_EXPORT_TOKEN` Worker secret. Browser admin use exchanges the token for a short-lived HttpOnly admin session cookie; scripts may still use `Authorization: Bearer ...`. The private beta login uses invite codes or self-serve email links; `BETA_ACCESS_PASSWORD` works only for the founder emails in `FOUNDER_EMAIL_SHA256` / `FOUNDER_EMAIL_HASHES`; any other email gets the same answer as an unknown invite code. Every use is written to `admin_audit_log` as `access-password-sign-in`.

Large rendered crawls come with the paid plans: Pro crawls up to 10,000 pages (4 large crawls a month) and Agency up to 50,000 (20 a month), read from the account's active entitlement (`shared/crawl-depth.js` `LARGE_CRAWL_PLANS`). A crawl starts from the sitemap and the start URL, then follows internal links found on each rendered page until it reaches the plan's cap. When it finishes, `GET /api/large-crawls/{id}` returns a site-wide count of each problem (`shared/large-crawl-issues.js`) and each problem downloads as a CSV of its pages. `SEOFIXKIT_LARGE_CRAWL_ENABLED=true` opens large crawls to every account at 50,000 pages; `false` pauses them for everyone.

Large-crawl browser workers run on the scheduled Worker whenever a crawl is queued and the `BROWSER` binding exists. Set `SEOFIXKIT_LARGE_CRAWL_WORKERS_ENABLED=false` to pause them. Each tick works up to `SEOFIXKIT_LARGE_CRAWL_WORKER_BATCHES` crawls side by side (default 3, max 5), claims `SEOFIXKIT_LARGE_CRAWL_WORKER_URLS` URLs at a time (default and max 50), and stops at `SEOFIXKIT_LARGE_CRAWL_WORKER_PAGES` pages (default 2,000, which keeps one invocation under the 10,000-subrequest limit) or after `SEOFIXKIT_LARGE_CRAWL_WORKER_BUDGET_MS` (default 10 minutes, max 12, inside the 15-minute cron wall clock). Renders honour each crawl's `max_concurrency` and `crawl_delay_ms`.

### Key page monitoring

Every scheduled site on Pro has up to 10 key pages (the start URL plus the first pages of its latest report) re-fetched every day, and every hour on Agency (`worker/lib/key-page-watch.js`, cron task `runKeyPageWatch`). Each run compares status, noindex (meta and header), canonical, title, robots.txt and redirects with the last run using `shared/page-changes.js`; a critical change is fetched a second time before the `page.critical_change` webhook (with `source: "key_page_watch"`) and an email go out, and the same change is never alerted twice. `SEOFIXKIT_KEY_PAGE_WATCH=false` pauses it.

### Scheduled run and D1 load

The Worker's cron tick (`worker/lib/scheduled.js`) runs its tasks one after another. D1 answers "DB is overloaded. Requests queued for too long." and drops the connection when one tick holds too many queries at once, so the two tasks that fan out over a list — the uptime sweep and the ops digest — run their work through `worker/lib/bounded.js`, which holds at most eight D1 calls in flight. `D1_MAX_CONCURRENCY` in that file is the ceiling both of them read.

Both tasks used to break it. The uptime sweep started all 25 due sites at once, and the ops digest started all 12 of its count queries at once. PR #289 added a retry on top of both, which hid the errors but left the cause in place.

## Dodo checkout

The paid repair CTA uses a hosted Dodo checkout session. The product is `SEO Fix Pack`, mapped through `DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID`; customer-facing copy must stay limited to one proof-backed repair pass plus one rerun, with no ranking promise.

Visible pricing comes from Dodo's checkout preview endpoint. If the API key, product id, brand id, explicit environment, or webhook secret is missing, the app pauses checkout instead of showing a hardcoded fallback price.

Fix Pack checkout can carry the selected repair queue issue in request/checkout metadata so fulfillment can start from the proven queue item. That metadata is context only; Dodo remains the source of truth for checkout, payment, refunds, disputes, and visible price.

Pro checkout uses `DODO_SEOFIXKIT_PRODUCT_MONITORING_ID` and opens only from a verified workspace when Dodo subscription config is complete. A checkout URL does not activate monitoring; signed Dodo subscription webhooks upsert or revoke the `proof_monitoring` entitlement in `offer_entitlements`.

Repair Sprint checkout uses `DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID` and opens only from a private report after at least one executable repair proposal is owner-approved. It reuses the existing paid repair request and fulfillment path; Dodo remains the source of truth for checkout, payment, refunds, disputes, and visible price.

The private `/beta/billing` portal follows the BillingSDK self-serve billing pattern, but the implementation keeps Dodo calls inside the Worker. The official BillingSDK React transport currently adds generic client hooks around a separate API surface, so this repo uses the same customer-portal shape without moving Dodo provider logic or secrets into the browser.

For production rehearsals, the live audit batch runner can run a test-only Fix Pack webhook drill by setting `SEOFIXKIT_FIX_PACK_PROOF=1` and `SEOFIXKIT_FIX_PACK_WEBHOOK_DRILL=1`. The drill uses the admin token to create a proof session for a founder email, creates only an `is_test` Fix Pack request, signs a Dodo-shaped webhook, and proves the Worker can process that test request without printing secrets, checkout URLs, or session ids. It does not prove a real card payment, Dodo-originated webhook delivery, or customer repair delivery.

Cloudflare vars in `cloudflare.config.ts` hold the public Dodo brand/product identifiers and environment mode. A product id for an offer whose Dodo product is not wired yet is added to `cloudflare.config.ts` at that point; until it is present that offer's checkout stays gated and fails closed:

- `DODO_SEOFIXKIT_BRAND_ID`
- `DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID`
- `DODO_SEOFIXKIT_PRODUCT_MONITORING_ID`
- `DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID` (added to `cloudflare.config.ts` when the Repair Sprint product is wired; Repair Sprint checkout stays gated until then)
- `DODO_SEOFIXKIT_PRODUCT_AGENCY_ID` (the Agency Workspace subscription product; `/api/beta/agency-checkout` stays closed until it is set)
- `DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID` and `DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_ID` (optional yearly subscription products; when set, the pricing page shows the yearly price and billing offers "Pay yearly". Webhooks accept either product for the plan)
- `DODO_SEOFIXKIT_PRODUCT_<PLAN>_T1_ID` and `..._T2_ID` (optional regional prices for lower-income countries, for `FIX_PACK`, `MONITORING`, `MONITORING_ANNUAL`, `AGENCY` and `AGENCY_ANNUAL`; each tier stays hidden until its ID is set. List, suggested prices and setup: `docs/regional-pricing.md`)
- `DODO_SEOFIXKIT_ENVIRONMENT`
- `DODO_SEOFIXKIT_ADAPTIVE_CURRENCY_FEES_INCLUSIVE`

Cloudflare secrets hold private credentials:

- `DODO_SEOFIXKIT_API_KEY`
- `DODO_SEOFIXKIT_WEBHOOK_SECRET`
- `SEOFIXKIT_EMAIL_FROM`
- `SEOFIXKIT_API_WEBHOOK_SECRET` (seeds customer webhook signing; webhook delivery fails closed without it)
- `SEOFIXKIT_COOKIE_SECRET` (signs client-report unlock cookies; password unlock fails closed without it)
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (Web Push alerts; make the pair with `npm run push:keys`; push stays off without them, see `docs/push-notifications.md`)

The Dodo webhook endpoint is:

```text
https://seofixkit.com/api/webhooks/dodo
```

## Fix Pack fulfillment

Paid requests move through `checkout_created`, webhook-only `paid`, `in_progress`, `delivered`, plus Dodo-driven `payment_failed`, `refunded`, `refund_failed`, and `disputed` states. Admin cannot mark a request paid manually.

The admin queue can assign an owner, keep private notes, set customer-visible notes, set due and next-update times, attach a delivery URL, and link a validated final rerun report. Delivery requires a customer note, delivery link, and final rerun report for the same owner, same host, and after payment. When repair proposals exist for a request, at least one executable proposal must be owner-approved before delivery can be marked complete. Repair Sprint eligibility is shown from approved proposal state, and separate Repair Sprint checkout remains config-gated until its Dodo product is wired.

Access-link, payment-success, repair-started, delivery-ready, and daily ops digest emails use Cloudflare Email Service from the Worker through the `EMAIL` `send_email` binding in `cloudflare.config.ts`. No API key is needed, but `seofixkit.com` must be onboarded to Email Service in the Cloudflare dashboard, and these Worker values must be set before email can send:

- `SEOFIXKIT_EMAIL_FROM` (for example `hello@seofixkit.com`, on the onboarded Email Service domain)
- `SEOFIXKIT_ADMIN_EMAIL`
- optional `SEOFIXKIT_REPLY_TO`

## Custom domain

`seofixkit.com` is the canonical host. The Worker config attaches both the apex and `www` hostnames:

```jsonc
"routes": [
  { "pattern": "seofixkit.com", "custom_domain": true },
  { "pattern": "www.seofixkit.com", "custom_domain": true }
]
```

The `www` hostname stays attached only so its requests reach the Worker, which
permanently 301-redirects every `www.seofixkit.com` request onto the apex host
with the path and query intact. Every URL the Worker serves (page canonicals,
social tags, `robots.txt`, `sitemap.xml`, `llms.txt`, and fixture URLs) is
generated from the apex origin, so canonicals and the sitemap are apex-only.
The assets binding runs the Worker first for every request (`run_worker_first:
true`), so static assets (`/assets/*`, `/favicon.svg`, `/security.txt`) are
redirected off `www` as well instead of being served straight from the asset
CDN on a second host.

## Product boundary

This MVP can beat weak SEO audit tools on accuracy and fix quality. Competitor benchmarks are public homepage proof snapshots only. Self-serve rendered repair crawl currently supports up to 1,000 pages inside a normal report, while sitemap inventory can discover up to 50,000 URLs and separate large-crawl jobs can store 50,000-page frontier, batch, retry, proof, and incremental-crawl metadata. Large crawls are early access and must not be sold as completed 50,000-page rendered validation until every large-crawl batch has page-level proof and merge readiness is clear. Crawl intelligence is based on the rendered crawl and the sitemap inventory sample; orphan URLs and cannibalization are repair heuristics, not full-site rank or index data. Backlink data starts with supplied/imported rows and link-edge history; it does not provide proprietary backlink discovery. Keyword/rank data starts with supplied/imported Search Console or rank-tracker rows and observation history; it does not provide live keyword volume providers, traffic estimates, or continuous rank tracking yet. Local SEO audit uses supplied business details and citation URLs; it does not scrape private Google Business Profile data or discover every citation automatically. Platform SEO audit uses rendered public proof only; it does not log into WordPress, Shopify, WooCommerce, Magento, Google Business Profile, or private plugin/admin settings. AI Answer Readiness is proof-derived from rendered content, schema, canonical/link clarity, sitemap context, and optional `/llms.txt`; it does not sample answer engines or monitor citations. Growth opportunities are draft-only briefs from verified keyword, competitor, AI-readiness, or crawl gaps; they do not auto-publish, create CMS drafts, open pull requests, or promise rankings, traffic, citations, or revenue. Repair agent actions, implementation packs, and repair proof receipts are reviewable records, drafts, handoff documents, and proof artifacts only; they do not publish CMS changes, open GitHub pull requests, merge code, or call provider admin APIs. Paid Growth Add-On billing/integrations remain roadmap. Live AI-engine visibility tracking and AI citation monitoring are not live.
