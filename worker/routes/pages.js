import { WEBHOOK_EVENTS } from "../../shared/webhook-events.js";
import { SITE_FOOTER, SITE_NAV, SITE_TAGLINE } from "../../shared/site-nav.js";
import { SHOPIFY_AUDIT_SAMPLE } from "../../shared/shopify-audit-sample.js";
import { curlyQuotesHtml, escapeHtml } from "../../shared/html.js";
import { FREE_TOOLS } from "../../shared/free-tools/catalog.js";
import { DEMO_REPORT_SCRIPT, DEMO_REPORT_STYLE, demoReportMain } from "./demo-report.js";
import { publicPlans } from "../lib/plan-pricing.js";
import { trackedEnginesText } from "../lib/ai-answer-engines.js";
import { dodoAgencyAnnualProductId, dodoMonitoringAnnualProductId } from "../../shared/dodo.js";
import { articleFor, CHANGELOG, COMPARISONS } from "../../shared/acquisition-pages.js";
import { GLOSSARY } from "../../shared/glossary.js";
import { VAT_INVOICE_LINE } from "../../shared/pricing-flags.js";
import { OFFER_KEYS, PAID_AGENCY_LIMITS, PAID_MONITOR_LIMIT } from "../../shared/offers.js";
import { trialTimeline } from "../../shared/trial-timeline.js";
import {
  AI_ANSWER_PROVIDER_NAMES,
  AI_DRAFT_USES,
  AI_FAN_OUT_CLAUSE,
  AI_GOOGLE_DATA_SENTENCE,
  AI_VISIBILITY_GOOGLE_DATA_SENTENCE,
  GOOGLE_DATA_VENDOR_SENTENCE,
  SEARCH_DATA_SUBPROCESSORS,
  AI_GOOGLE_DATA_SHORT,
  AI_GOOGLE_DATA_USE_LIST,
  AI_SUBPROCESSORS
} from "../../shared/subprocessors.js";
import { BLOG_POSTS } from "../../shared/blog-posts.js";
import { SUPPORT_REPLY_PROMISE } from "../../shared/support-promise.js";
import { RUM_WINDOW_DAYS, ownRumAttribute } from "../../shared/real-visitors.js";
import { formatSpeedValue } from "../lib/performance.js";
import { HELP_ARTICLES } from "../../shared/help-articles.js";
import { ogCardUrl } from "./og-cards.js";
import { NEW_LOOK_HEAD_SCRIPT } from "../lib/new-look.js";
import { dataForSeoOn, rankTrackingOn } from "../lib/rank-tracking.js";
import { agencyBookingForm } from "../../shared/agency-booking.js";

const SOCIAL_IMAGE_PATH = "/og-image.png";
const SOCIAL_IMAGE_WIDTH = 1200;
const SOCIAL_IMAGE_HEIGHT = 630;

const socialImageMeta = (alt = "SEO Fix Kit: the SEO audit that checks its own work") => `
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="${SOCIAL_IMAGE_WIDTH}" />
    <meta property="og:image:height" content="${SOCIAL_IMAGE_HEIGHT}" />
    <meta property="og:image:alt" content="${escapeHtml(alt)}" />`;

const yearlyBillingOn = (env = {}) => Boolean(dodoMonitoringAnnualProductId(env) || dodoAgencyAnnualProductId(env));

const llmsText = (origin, env = {}) => `# SEO Fix Kit

SEO Fix Kit is a self-serve SEO and AI-search audit that renders every page in a real browser, shows the evidence for each problem, and ships the fixes as ready-to-ship files or, where the owner connects them, as a GitHub pull request or a previewed WordPress, Shopify or Webflow change that can be undone. A rerun confirms what got fixed.

How buying works: the audit is free and shows a site's score and names every problem it found, by area and severity. A one-time Fix Pack unlocks one report with the pages, evidence and fix files for every problem. Pro (billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly; yearly billing is coming soon"}) unlocks every report you run, weekly re-audits and one-click CMS fixes. Data features such as Search Console, AI visibility tracking, keyword volumes and rank tracking are listed on /pricing only while they are switched on, so check there for what is live. Agency Workspace (billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly"}) adds client branding, report domains, the lead-capture audit widget and 25 client sites. Prices are on /pricing.

## Pages
- [${origin}/](https://seofixkit.com/): Homepage: what the audit checks, how fixes ship, and the free check.
- [${origin}/check](https://seofixkit.com/check): Anonymous one-page browser-rendered SEO audit. No account, no stored report, no ranking promises.
- [${origin}/demo](https://seofixkit.com/demo): Public sample report for a made-up 46-page React app: score breakdown, raw-vs-rendered evidence, fixes, AI fix prompts, repair queue and a rerun.
- [${origin}/methodology](https://seofixkit.com/methodology): Proof standard, limits, and boundaries. No ranking or citation guarantees.
- [${origin}/pricing](https://seofixkit.com/pricing): Pricing: the free audit, the one-time Fix Pack per report, and the Pro and Agency Workspace plans, billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly"}. Dodo checkout is the price source of truth.
- [${origin}/proof](https://seofixkit.com/proof): Case study: a before/after repair proof receipt, published with consent.
- [${origin}/small-business-seo-audit](https://seofixkit.com/small-business-seo-audit): Proof-backed SEO audit for small businesses. Check one page free, pay only when real fixes exist.
- [${origin}/rendered-vs-static-seo-audit](https://seofixkit.com/rendered-vs-static-seo-audit): Renders pages in a real browser to compare raw HTML with the rendered DOM — guarding static-crawler false positives and showing AI crawler visibility for JavaScript-blind crawlers like GPTBot, ClaudeBot, PerplexityBot, and CCBot.
- [${origin}/ai-answer-readiness](https://seofixkit.com/ai-answer-readiness): Proof-derived AI Answer Readiness from rendered content, schema, links, sitemap context, and optional llms.txt. Citation tracking across AI engines is a separate Pro and Agency Workspace feature.
- [${origin}/shopify-seo-audit](https://seofixkit.com/shopify-seo-audit): SEO audit for Shopify stores, with problem counts from a ${SHOPIFY_AUDIT_SAMPLE.completed}-store sample of public Shopify stores audited on ${SHOPIFY_AUDIT_SAMPLE.auditDate}. Counts only; no store is named.
- [${origin}/support](https://seofixkit.com/support): Support and contact page.
- [${origin}/agencies](https://seofixkit.com/agencies): Finished SEO fixes for agencies: fixes written into each client's SEO plugin and rerun to prove them, plus white-label client reports, client sites, team seats and the lead-capture audit widget.
- [${origin}/security](https://seofixkit.com/security): Security and trust: sign-in, encrypted tokens, site verification, how we build and scan the code, compliance, incident response, a security questionnaire (CSV at /security/questionnaire.csv) and vulnerability reporting.
- [${origin}/accessibility](https://seofixkit.com/accessibility): Accessibility statement: WCAG 2.2 AA target, automated axe checks, known gaps and how to report a barrier.
- [${origin}/press](https://seofixkit.com/press): Press kit: description, facts, logos and contact.
- [${origin}/ai-prompts](https://seofixkit.com/ai-prompts): Example prompts for using SEO Fix Kit from Claude, ChatGPT and other MCP clients.
- [${origin}/agent-skills](https://seofixkit.com/agent-skills): 21 free agent skills for Claude Code, Cursor, Codex and other agents (audit and fix, Search Console, keyword gap, AI answers, weekly check-in, daily SEO loop), with install steps. Index: ${origin}/.well-known/agent-skills/index.json.
- [${origin}/privacy](https://seofixkit.com/privacy): Privacy policy: what we collect, every processor, Google user data (Limited Use), retention and deletion.
- [${origin}/terms](https://seofixkit.com/terms): Terms of service, including plan renewal, cancellation and refunds.
- [${origin}/dpa](https://seofixkit.com/dpa): Data processing agreement for agencies.
- [${origin}/docs/api](https://seofixkit.com/docs/api): API reference: every REST endpoint with parameters, curl examples and responses.
- [${origin}/openapi.json](https://seofixkit.com/openapi.json): OpenAPI 3.1 spec for the REST API. Official JavaScript (@seofixkit/sdk) and Python (seofixkit) clients are generated from it.
- [${origin}/issues](https://seofixkit.com/issues): Issue library: what each audit check means, why it matters and how to fix it. Each page also has a .md version.
- [${origin}/checks](https://seofixkit.com/checks): Check catalogue: the full counted list of every check an audit runs, by area and severity (also /checks.json and /checks.md).
- [${origin}/seo-myths](https://seofixkit.com/seo-myths): SEO myths we deliberately don't flag (keyword density, text-to-HTML ratio, toxic link scores, sitemap priority, llms.txt as a ranking factor), each with Google's documentation and what we check instead.
- [${origin}/status](https://seofixkit.com/status): Live service status, including each integration.
- [${origin}/docs](https://seofixkit.com/docs): Searchable help center and API docs.
- [${origin}/changelog](https://seofixkit.com/changelog): What shipped, newest first.
- [${origin}/blog](https://seofixkit.com/blog): Guides to technical SEO and AI search readiness.

## Help center
Each link below is the article's Markdown version (/docs/<slug>.md); the HTML page is /docs/<slug>. All articles in one file: ${origin}/llms-full.txt
${HELP_ARTICLES.map((article) => `- [${origin}/docs/${article.slug}](https://seofixkit.com/docs/${article.slug}.md): ${article.summary}`).join("\n")}

## Comparisons
${COMPARISONS.map((item) => `- [${origin}/vs/${item.slug}](https://seofixkit.com/vs/${item.slug}): SEO Fix Kit vs ${item.rival}.`).join("\n")}
- [${origin}/best-seo-tools-for-agencies](https://seofixkit.com/best-seo-tools-for-agencies): The best SEO tools for agencies, with who each suits, its starting price and where it beats SEO Fix Kit.

## Blog
${BLOG_POSTS.map((post) => `- [${origin}/blog/${post.slug}](https://seofixkit.com/blog/${post.slug}): ${post.description}`).join("\n")}

## Integrations, glossary, templates and comparisons
- [${origin}/integrations](https://seofixkit.com/integrations): Every integration (Search Console, GA4, Bing Webmaster Tools, GitHub, WordPress, Shopify, Webflow, Slack, Teams, Jira, Linear, Asana, Google Ads, MCP, API) with setup steps.
- [${origin}/glossary](https://seofixkit.com/glossary): ${GLOSSARY.length} technical SEO and AI search terms, each with why it matters and how to fix it.
- [${origin}/templates](https://seofixkit.com/templates): Free downloadable templates: audit report, client report, technical SEO checklist, robots.txt for AI crawlers, llms.txt starter, redirect map.
- [${origin}/vs](https://seofixkit.com/vs): Honest comparisons with ${COMPARISONS.map((item) => item.rival).join(", ")}.

## Free tools
No account. Generators run in the browser and send nothing to SEO Fix Kit; live URL checks fetch the address you enter once and keep no copy.
- [${origin}/tools](https://seofixkit.com/tools): Index of the free SEO tools.
${FREE_TOOLS.map((tool) => `- [${origin}/tools/${tool.slug}](https://seofixkit.com/tools/${tool.slug}): ${tool.description}`).join("\n")}

Live product claims:
- Visitors can request a secure email access link.
- Anyone can anonymously check one public page URL at /check and see real-browser evidence, the false alarms it rules out, and the score and where the real problems are, with no account and no stored report. Each problem's evidence and fix come with a Fix Pack or a plan.
- Verified sessions can run rate-limited private audits and save owner-only reports.
- Verified sessions can choose self-serve crawl depth up to 1,000 pages per queued audit.
- Reports include robots.txt and sitemap crawl inventory up to 50,000 discovered URLs.
- Large rendered crawl jobs (staged 50,000-page plans) are early access: they store frontier, batch, retry, proof, and merge-readiness state, and batches render gradually in the background over days to weeks.
- Reports include rendered crawl intelligence for internal link depth, low-inbound pages, sitemap-sample orphan candidates, duplicate metadata/content, parameterized URLs, and keyword-cannibalization heuristics.
- Saved reruns include audit-history deltas for fixed, new, and still-open proven issues.
- Reports include rendered browser resource-waterfall proof with slow, heavy, and render-blocking repair actions.
- Verified sessions can import backlink rows for live/lost link proof, repair actions, and import-backed link-edge history.
- Verified sessions can supply local business details, keywords, and citation URLs for local SEO proof and repair actions.
- Verified sessions can import Search Console or rank-tracker keyword rows for low-CTR, page-two, decline, cannibalization, intent-match, uncrawled landing-page repair actions, and rank observation history.
- Reports include rendered WordPress and ecommerce platform proof for Product schema, breadcrumbs, faceted links, archives, and plugin resource impact.
- Reports include proof-derived AI Answer Readiness checks for rendered content depth, helpful schema, canonical/internal-link clarity, question-led structure, sitemap context, and optional llms.txt reachability. When imported Search Console rows are present, those faults are ranked by clicks and impressions on the affected pages.
- Intent-matching landing pages at ${origin}/small-business-seo-audit, ${origin}/rendered-vs-static-seo-audit, and ${origin}/ai-answer-readiness describe the proof-backed small-business audit, the rendered-vs-static proof loop framed as AI crawler visibility (GPTBot, ClaudeBot, PerplexityBot, and CCBot read raw HTML without executing JavaScript), and the site-proof AI Answer Readiness boundary; ${trackedEnginesText(env) ? `AI citation tracking across ${trackedEnginesText(env)} is a separate Pro and Agency Workspace feature.` : "AI citation tracking is a separate Pro and Agency Workspace feature, switching on soon."}
- The Shopify audit page at ${origin}/shopify-seo-audit reports problem counts from a 2026-11-12 sample of 26 public Shopify stores audited with the same engine, without naming any store and without logging into Shopify admin.
- Reports include draft-only growth briefs from verified keyword, competitor, AI-readiness, and crawl gaps.
- Reports include a private repair queue with proof, acceptance checks, status, safe draft action records, approval state, owner-approved implementation packs, and proof receipts after fixed rerun proof.
- The account dashboard includes a repair-agent feed that ranks open repairs, drafted actions, applied items needing rerun proof, and monitor regressions.
- Developer API issue/report responses include safe repair_queue status. Approved-action implementation packs are fetched from /v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md; fixed-action proof receipts are fetched from /v1/audits/{audit_id}/repair-actions/{action_id}/proof.md; repair-action lifecycle webhooks are supported.
- Reports include SEO/GEO readiness checks for crawlable answer content, entity clarity, useful schema, internal context, and optional llms.txt boundaries.
- Dodo is the source of truth for visible Fix Pack pricing and checkout.
- Paid Fix Pack fulfillment includes a downloadable fix-files bundle (fix checklist, tracker CSV, per-page code, sitemap.xml, robots.txt changes, llms.txt, broken-link list, AI prompt), owner-approved repair proposals, status, delivery notes, and one rerun after fixes.
- Plan access activates from Dodo (or Shopify Billing) webhooks, not redirects.

Hosted-only differentiators vs free installable SEO agent skills:
- Free installable SEO agent skills are useful for quick, single-page checks and remain a good complement; SEO Fix Kit's hosted surfaces add the parts that need infrastructure and persistence.
- Hosted rendered crawl scope: self-serve audits up to 1,000 pages per queued audit, robots.txt and sitemap crawl inventory up to 50,000 discovered URLs, and staged large rendered crawl jobs for 50,000-page targets (early access; batches render gradually, never sold as completed 50K rendered validation).
- Persistent repair queue: proven issues stay tracked across saved reports with approval state, acceptance checks, status, and fixed-rerun proof receipts.
- Owner-approved implementation packs: private handoff documents with source proof and approval state for approved repair actions.
- Paid Fix Pack fulfillment: one proof-backed repair pass per report plus one rerun after fixes, with Dodo as the checkout and visible-price source of truth.
- Why not just use a free AI SEO agent skill? The plain answer is on ${origin}/methodology; the same boundaries apply to both, including no ranking or citation guarantees.

Agent-readable acquisition and action surfaces:
- Public context for agents: ${origin}/llms.txt, ${origin}/.well-known/skill.md, ${origin}/demo, ${origin}/methodology, ${origin}/pricing, ${origin}/proof, ${origin}/support, and ${origin}/terms.
- Anyone can check one page at ${origin}/check without an account. Signing in with an email link unlocks multi-page site audits on sites you verify.
- Self-serve API setup is owner-scoped at ${origin}/api/developer, with API keys from ${origin}/api/developer/tokens and lifecycle webhooks from ${origin}/api/developer/webhooks.
- Bearer-token API actions agents can use today: POST /v1/page-check, POST /v1/audits, GET /v1/audits/{audit_id}, GET /v1/audits/{audit_id}/issues, GET /v1/audits/{audit_id}/report, GET/PATCH /v1/audits/{audit_id}/repair-queue, POST /v1/audits/{audit_id}/repair-actions, PATCH /v1/audits/{audit_id}/repair-actions/{action_id}, GET /v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md, GET /v1/audits/{audit_id}/repair-actions/{action_id}/proof.md, GET/POST /v1/projects, POST /v1/projects/bulk, POST /v1/large-crawls, GET /v1/large-crawls/{large_crawl_id}, and POST/DELETE /v1/webhooks (subscribe a URL to any webhook event below; used by the Zapier and n8n apps). Every route is in the OpenAPI spec at ${origin}/openapi.json.
- Webhook events agents can subscribe to today: ${WEBHOOK_EVENTS.join(", ")}. Alerts among them: traffic.dropped (search clicks fell well below normal), site.expiring (a monitored domain or SSL certificate is close to expiring), ai_visibility.citation_lost (an AI answer or Google AI Overview stopped citing a tracked site), ai_visibility.dropped (AI answers name the brand 10+ points less often than at the last full check, beyond the margin of error, or a competitor overtook its share of voice), ai_visibility.area_dropped (a weekly local check found AI answers name the business less in a city or service area), ai_visibility.sentiment_dropped (AI answers about the brand turned 15 or more points more negative since the last full check), crawlers.silent (Googlebot, Bingbot or an AI answer crawler stopped visiting), connection.broken (a Google, Bing or Microsoft Ads connection stopped working), comment.mentioned (a teammate was @mentioned in a comment) and lead.created (a new audit-widget lead).
- Worker-only large-crawl batch claim/process/proof endpoints require x-seofixkit-worker-token and are not available to normal bearer API keys.
- MCP server: ${origin}/mcp (streamable HTTP, OAuth sign-in in the browser or an API key as Authorization: Bearer). Tools: page_check, check_draft, ask_audit, start_audit, list_audits, get_audit, get_audit_issues, get_audit_report, list_sites, get_usage, add_site, verify_site, get_site_settings, update_site_settings, list_site_notes, add_site_note, delete_site_note, keyword_research, keyword_metrics, keyword_gap, find_competitors, competitor_playbook, serp_results, backlink_history, backlink_report, bulk_domains, get_keyword_trends, get_rank_positions, set_daily_rank_checks, import_rank_history, set_rank_devices, set_rank_engines, set_tracked_keywords, get_content_inventory, content_brief, get_content_score, get_agent_desk, create_post_stack, list_post_stacks, record_post, check_posts, get_paid_ads_audit, competitor_ads, write_ad_copy, apply_ads_changes, publish_ad_draft, get_cms_fixes, get_cms_fix_preview, apply_cms_fixes, verify_cms_fix, rollback_cms_fix, get_redirect_trace, list_redirects, get_redirect_preview, set_redirect, get_local_grid, get_amazon_search, set_amazon_search, check_amazon_search, get_reviews, draft_review_replies, post_review_reply, schedule_gbp_post, get_gbp_edit_preview, apply_gbp_edit, undo_gbp_edit, domain_links, link_opportunities, get_data_asset_ideas, record_outreach, do_not_contact, serp_insights, serp_settings, tag_keywords, list_tag_rules, set_tag_rule, and the Search Console tools gsc_list_properties, gsc_opportunities, gsc_comparison_queries, gsc_question_queries, gsc_query, gsc_inspect_url and gsc_list_sitemaps (read-only, the customer's own connected Search Console, paid plans), gsc_submit_sitemap, and bing_list_sites, bing_queries, bing_pages, bing_traffic, bing_crawl_issues, bing_inspect_url, bing_list_sitemaps, bing_ai_citations, bing_submit_urls and bing_submit_sitemap (the customer's own connected Bing Webmaster Tools, paid plans), and get_ai_visibility, get_ai_visibility_trend, track_ai_visibility, update_ai_visibility, run_ai_visibility, get_ai_fix_verdict, ai_visibility_explore, ai_prompt_volumes and ai_mentions_lookup (AI answer engine visibility for tracked sites, before-and-after verdicts for fixes, one-off questions with the cost shown first, AI search volume for questions, and how AI answers mention any brand or domain, Pro and Agency Workspace), gsc_ai_performance and import_ai_performance (imported Search Console generative AI and Bing AI Performance history, paid plans), clear_ai_performance (undo a wrong AI search import, paid plans), and get_ai_crawlers and get_ai_referrals (AI crawler visits from the beacon, crawls per AI visit, and GA4 visits from AI assistants, paid plans), get_clarity_insights (Microsoft Clarity AI-referred sessions and pages with rage clicks, dead clicks or script errors). Install: claude mcp add --transport http seofixkit ${origin}/mcp. Skill: npx skills add seofixkit.com. Without a paid plan, checks and audit results are a teaser: score and problem counts by area and severity, without the evidence or fixes.

Current product boundary:
- Public methodology and pricing pages describe the live proof loop, limits, and plans; they are not a public anonymous audit.
- Does not sell or claim completed 50,000-page rendered validation; large crawls (Pro and Agency Workspace, limits on the pricing page) run in staged batches, and a site summary is only marked ready once every batch has page-level proof.
- 100,000+ enterprise rendered crawls and browser-container fleet autoscaling are not live yet.
- Does not provide full-site rank, index, or orphan discovery beyond rendered crawl proof and sitemap inventory samples.
- Backlinks come from Common Crawl's public monthly web graph for paid accounts' sites and competitors, plus imported rows and the customer's own Bing Webmaster Tools account. ${dataForSeoOn(env) ? "Paid plans can also look up any domain's backlink summary and 12-month history from DataForSEO, one paid lookup per new domain. " : ""}It is not an Ahrefs-scale live index.
- Keyword volumes come from Bing keyword data, Google Ads Keyword Planner or DataForSEO, calibrated with the customer's own Search Console. Search Console query text (never clicks, pages or account details) goes to DataForSEO, Serper, Litescrape and our own Google Ads and Microsoft Advertising accounts for rank checks and volumes, and to the AI answer engines (including the ChatGPT and Gemini apps via DataForSEO) when the owner adds one as an AI visibility question, ${AI_FAN_OUT_CLAUSE}; see /privacy#google-user-data.${dataForSeoOn(env) ? " Paid plans can also run keyword research from DataForSEO Labs (related keywords and what a domain ranks for, with volume, difficulty, CPC and estimated traffic), one paid lookup per new keyword or domain." : ""}${rankTrackingOn(env) ? " Rank tracking checks a set number of keywords per plan on Google, shown on the pricing page; it is not unlimited." : " Rank tracking and keyword research are switching on soon."}
- AI Answer Readiness in reports is site-proof only. ${trackedEnginesText(env) ? `Pro and Agency Workspace add AI visibility tracking: share of voice, citations and gaps across ${trackedEnginesText(env)}.` : "AI visibility tracking (share of voice, citations and gaps in AI answers) is switching on soon for Pro and Agency Workspace."}
- Does not auto-publish growth content or promise rankings/traffic from growth briefs. Fixes reach a site only when the owner opens a GitHub pull request or applies a previewed CMS change (WordPress, Shopify, Webflow) with undo.
- Does not claim llms.txt is required for Google Search or Google generative search surfaces.
- Does not scrape private Google Business Profile data or discover every citation automatically.
- Connects to WordPress, Shopify or Webflow only through the owner's own approved connection, and never logs into WooCommerce, Magento or other admin settings.
- Implementation packs and repair proof receipts are private handoff/proof documents. SEO Fix Kit never merges code; GitHub pull requests and CMS changes happen only when the owner asks for them.
- Does not replace Ahrefs or Semrush.
- Does not provide anonymous multi-page audits; the anonymous surface is a single-page proof check with per-network and per-site rate limits.
- Does not expose unauthenticated agent actions beyond the single-page check at ${origin}/check.
- Does not guarantee rankings, traffic, indexing, or revenue.

Useful routes:
- ${origin}/
- ${origin}/check
- ${origin}/api/public-check
- ${origin}/api/health
- ${origin}/api/deep-health
- ${origin}/llms.txt
- ${origin}/privacy
- ${origin}/support
- ${origin}/terms
- ${origin}/demo
- ${origin}/methodology
- ${origin}/pricing
- ${origin}/proof
- ${origin}/small-business-seo-audit
- ${origin}/rendered-vs-static-seo-audit
- ${origin}/ai-answer-readiness
- ${origin}/shopify-seo-audit
- ${origin}/wordpress-seo-audit
- ${origin}/webflow-seo-audit
- ${origin}/tools
`;

const homeMarkdown = (origin) => `# SEO Fix Kit

Proof-backed SEO audits, self-serve repair queue, private implementation packs, and approval-safe repair-agent workflow.

Request a secure email access link to run a rate-limited private audit. The paid Fix Pack is one proof-backed repair pass for one report plus one rerun after fixes. No ranking promise is made.

Public proof before payment:
- Anonymous one-page check: ${origin}/check
- Sample proof report: ${origin}/demo
- Methodology and limits: ${origin}/methodology
- Pricing: ${origin}/pricing
- Small-business SEO audit: ${origin}/small-business-seo-audit
- Rendered vs static audit: ${origin}/rendered-vs-static-seo-audit
- AI Answer Readiness check: ${origin}/ai-answer-readiness
- Shopify store audit: ${origin}/shopify-seo-audit
- WordPress site audit: ${origin}/wordpress-seo-audit
- Webflow site audit: ${origin}/webflow-seo-audit

Start at ${origin}/.
`;

const serviceLd = (origin, description, offers = null) => ({
  "@context": "https://schema.org",
  "@type": "Service",
  "@id": `${origin}/#service`,
  name: "SEO Fix Kit",
  serviceType: "SEO and AI search audit",
  url: `${origin}/`,
  areaServed: "Worldwide",
  provider: { "@type": "Organization", "@id": `${origin}/#organization`, name: "SEO Fix Kit", url: `${origin}/` },
  description,
  ...(offers?.length ? { offers } : {})
});

const ldBlock = (value) =>
  `<script type="application/ld+json">${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`;

const LIGHT_PAGE_COLOR = "#fbfaf7";
const DARK_PAGE_COLOR = "#070908";

/** @param {boolean} followsDark */
const themeColorMeta = (followsDark) =>
  followsDark
    ? `
    <meta name="theme-color" content="${LIGHT_PAGE_COLOR}" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="${DARK_PAGE_COLOR}" media="(prefers-color-scheme: dark)" />`
    : `
    <meta name="theme-color" content="${LIGHT_PAGE_COLOR}" />`;

const publicAssetHead = (
  origin,
  { rum = true, chat = true, followsDark = false } = {}
) => `${themeColorMeta(followsDark)}
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <link rel="apple-touch-icon" href="${origin}/apple-touch-icon.png" sizes="180x180" />
    <link rel="preload" href="/fonts/inter-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="stylesheet" href="/tokens.css" />
    <script nonce="__SFK_NONCE__">document.documentElement.classList.add("js");${NEW_LOOK_HEAD_SCRIPT}</script>
    <script src="/site.js"${rum ? ownRumAttribute() : ""}${chat ? "" : " data-no-chat"} defer></script>`;

function siteHeader(origin, currentPath = "") {
  const current = (href) => (href === currentPath ? ' aria-current="page"' : "");
  const chevron =
    '<svg aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3 4.5 3 3 3-3" /></svg>';
  const links = SITE_NAV.map((entry) => {
    if (!entry.items) {
      const kind = entry.kind ? ` class="site-nav-${entry.kind}"` : "";
      return `<a${kind} href="${origin}${entry.href}"${current(entry.href)}>${entry.label}</a>`;
    }
    const items = entry.items
      .map(
        ({ href, label, text }) =>
          `<a href="${origin}${href}"${current(href)}><strong>${label}</strong><span>${text}</span></a>`
      )
      .join("\n              ");
    return `<div class="site-nav-group" data-nav-group>
            <button class="site-nav-trigger" type="button" aria-expanded="false" aria-controls="site-nav-${entry.id}">${entry.label}${chevron}</button>
            <div class="site-nav-menu" id="site-nav-${entry.id}">
              ${items}
            </div>
          </div>`;
  }).join("\n          ");
  return `<a class="site-skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <a class="brand" href="${origin}/">SEO Fix Kit</a>
        <nav class="site-nav" id="site-nav" aria-label="Main">
          ${links}
        </nav>
        <div class="site-header-actions">
          <a class="btn btn-primary btn-sm header-cta" href="${origin}/check">Check a page</a>
          <button class="site-menu-button" type="button" aria-controls="site-nav" aria-expanded="false" data-site-menu>
            Menu
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M2.5 5h11M2.5 11h11" /></svg>
          </button>
        </div>
      </div>
    </header>`;
}

const CTA_PRIMARY = { href: "/check", label: "Check a page" };
const CTA_SECONDARY = { href: "/#get-started", label: "Create an account" };

const ctaActionLinks = (origin, { primary = CTA_PRIMARY, secondary = CTA_SECONDARY } = {}, size = " btn-lg") => `
          <a class="btn btn-primary${size}" href="${origin}${primary.href}">${escapeHtml(primary.label)} <span class="arrow" aria-hidden="true">→</span></a>
          ${secondary ? `<a class="btn btn-secondary${size}" href="${origin}${secondary.href}">${escapeHtml(secondary.label)}</a>` : ""}
        `;

const heroActions = (origin, cta) => `<div class="hero-actions">${ctaActionLinks(origin, cta, "")}</div>`;

const siteCtaDefaults = {
  title: "See what’s wrong with your site.",
  text: "SEO Fix Kit shows what’s wrong with your site and how to fix it. Check one page free with no account, or audit the whole site and fix what it finds.",
  primary: CTA_PRIMARY,
  secondary: CTA_SECONDARY
};

const siteCtaBand = (
  origin,
  { title = siteCtaDefaults.title, text = siteCtaDefaults.text, primary = CTA_PRIMARY, secondary = CTA_SECONDARY } = {}
) => `<section class="site-cta" data-theme="dark" aria-labelledby="site-cta-title">
        <h2 id="site-cta-title">${escapeHtml(title)}</h2>${
          text
            ? `
        <p>${escapeHtml(text)}</p>`
            : ""
        }
        <div class="site-cta-actions">${ctaActionLinks(origin, { primary, secondary })}</div>
      </section>`;

const siteEnd = (
  origin,
  { title, text, primary = CTA_PRIMARY, secondary = CTA_SECONDARY } = {}
) => `<section class="band site-end" aria-labelledby="site-end-title">
        <h2 id="site-end-title">${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ""}
        <p class="site-end-links"><a href="${origin}${primary.href}">${escapeHtml(primary.label)} <span aria-hidden="true">→</span></a>${
          secondary ? `<a href="${origin}${secondary.href}">${escapeHtml(secondary.label)}</a>` : ""
        }</p>
      </section>`;

const pageEnd = (origin, cta, closing) =>
  closing === "none" ? "" : closing === "light" ? siteEnd(origin, cta ?? siteCtaDefaults) : siteCtaBand(origin, cta);

const CHECK = { href: "/check", label: "Check a page free" };
const SIGN_UP = { href: "/#get-started", label: "Create a free account" };
const SUPPORT = { href: "/support", label: "Contact support" };
const PAGE_CTAS = [
  [
    /^\/pricing$/,
    {
      title: "Start free. Upgrade when it pays.",
      text: "Audits are free. Pay for a Fix Pack only when a report finds something worth fixing.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/agent-skills$/,
    {
      title: "Connect free, then ask your agent.",
      text: "Create a free account, connect the MCP server and your agent can audit a page today. Upgrade when you want full evidence and fixes.",
      primary: SIGN_UP,
      secondary: { href: "/docs/mcp", label: "MCP setup guide" }
    }
  ],
  [
    /^\/agencies$/,
    {
      title: "Get one client site fixed free.",
      text: "For the first 10 agencies, we fix one client site free. Tell us the site and we reply by email.",
      primary: { href: "/agencies#free-fix", label: "Get one client site fixed free" },
      secondary: null
    }
  ],
  [
    /^\/vs(\/|$)/,
    {
      title: "Run both on your own site.",
      text: "Check one page free with no account, and compare what it finds with the tool you use today.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/issues\//,
    {
      title: "Check your site for this problem.",
      text: "The free page check loads a page in a real browser and shows whether this problem is there, with the evidence.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/(issues|checks|seo-myths)$/,
    {
      title: "Run every check on your own site.",
      text: "A free account audits up to 1,000 pages and ranks each problem by what fixing it is worth.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/tools(\/|$)/,
    {
      title: "Go from one tool to the whole site.",
      text: "Each tool checks one thing. A free audit checks up to 1,000 pages for every problem and ranks the fixes.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/templates(\/|$)/,
    {
      title: "Let the audit work through the checklist.",
      text: "A free audit runs these checks across your site and shows what passes and what to fix.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/blog(\/|$)/,
    {
      title: "Run these checks on your own site.",
      text: "Check one page free with no account, or audit the whole site with a free account.",
      primary: CHECK,
      secondary: SIGN_UP
    }
  ],
  [
    /^\/integrations(\/|$)/,
    {
      title: "Audit your site, then connect your tools.",
      text: "Start with a free audit. Connect Search Console, analytics and your CMS when you want their data next to each fix.",
      primary: SIGN_UP,
      secondary: CHECK
    }
  ],
  [
    /^\/(accessibility|security|status|press)$/,
    {
      title: "Questions about this page?",
      text: SUPPORT_REPLY_PROMISE.general,
      primary: SUPPORT,
      secondary: null
    }
  ]
];

const PLANS_LINK = { href: "/pricing", label: "See plans and prices" };
const PROOF_LINK = { href: "/proof", label: "See a real fix: 85 to 100 in two fixes" };
const PAGE_NEXT_LINKS = [
  [/^\/vs\/[^/]+$/, [PLANS_LINK, PROOF_LINK]],
  [/^\/check$/, [PLANS_LINK, PROOF_LINK]],
  [/^\/(pricing|agencies)$/, [PROOF_LINK]]
];

const nextStepLinks = (origin, path = "") => {
  const links = PAGE_NEXT_LINKS.find(([pattern]) => pattern.test(path.replace(/\/$/, "")))?.[1];
  if (!links) return "";
  return `<section class="band next-step" aria-labelledby="next-step-title">
        <h2 id="next-step-title">Before you decide</h2>
        <ul class="next-links">${links
          .map((link) => `<li><a href="${origin}${link.href}">${escapeHtml(link.label)}</a></li>`)
          .join("")}</ul>
      </section>`;
};

const pageCta = (path = "") => PAGE_CTAS.find(([pattern]) => pattern.test(path.replace(/\/$/, "")))?.[1];

const closingCta = (path, body = "") => {
  const cta = pageCta(path);
  return cta?.text && body.includes(cta.text) ? { ...cta, text: "" } : cta;
};

const faqList = (items) =>
  `<div class="faq">${items.map(({ q, a }) => `<details><summary>${escapeHtml(q)}</summary><p>${escapeHtml(a)}</p></details>`).join("")}</div>`;

function siteFooter(origin) {
  const link = ({ href, label }) => `<a href="${href.startsWith("/") ? origin + href : href}">${label}</a>`;
  const columns = SITE_FOOTER.map(
    (column) => `
        <nav aria-label="${column.title}">
          <h2>${column.title}</h2>
          ${column.links.map(link).join("\n          ")}
        </nav>`
  ).join("");
  return `<footer class="site-foot">
        <div class="site-foot-brand">
          <a class="brand" href="${origin}/">SEO Fix Kit</a>
          <p>${SITE_TAGLINE}</p>
        </div>${columns}
      </footer>`;
}

function pageSocialHead({ origin, title, description, path = "/" }) {
  const url = `${origin}${path}`;
  const image = ogCardUrl(origin, path, title, description);
  const jsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: title,
    description,
    url,
    isPartOf: { "@type": "WebSite", name: "SEO Fix Kit", url: origin },
    publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin }
  }).replace(/</g, "\\u003c");
  return `
    <link rel="canonical" href="${url}" />${publicAssetHead(origin)}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="SEO Fix Kit" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:image" content="${escapeHtml(image)}" />${socialImageMeta(title)}
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${escapeHtml(image)}" />
    <script type="application/ld+json">${jsonLd}</script>`;
}

const DEMO_TITLE = "Sample SEO audit report - SEO Fix Kit";
const DEMO_DESCRIPTION =
  "A full sample SEO Fix Kit report for a made-up 46-page React app: score, problems with raw vs rendered evidence, fixes, AI prompts, repair queue and rerun.";

const demoHtml = (origin, { newLook = false } = {}) => `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${DEMO_TITLE}</title>
    <meta name="description" content="${escapeHtml(DEMO_DESCRIPTION)}" />
${pageSocialHead({ origin, title: DEMO_TITLE, description: DEMO_DESCRIPTION, path: "/demo" })}
    <style>
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 1120px; min-width: 0; padding: clamp(40px, 6vw, 72px) 22px 64px; }
${DEMO_REPORT_STYLE}
    </style>
  </head>
  <body>
    ${siteHeader(origin, "/demo")}
    <main class="hero-light demo" id="main">
      ${demoReportMain(origin, undefined, { newLook })}
      ${siteCtaBand(origin, {
        title: "Get this report for your own site.",
        text: "Check one page free with no account, or create a free account to audit your whole site.",
        primary: { href: "/check", label: "Check your page free" },
        secondary: SIGN_UP
      })}
    </main>
    ${siteFooter(origin)}
    <script nonce="__SFK_NONCE__">${DEMO_REPORT_SCRIPT}</script>
  </body>
</html>`;

const loopSquare = (index, step) => {
  const row = Math.floor(index / 18);
  let state = (index * 7) % 5 === 0 ? "warn" : (index * 11) % 6 === 0 ? "notice" : "fine";
  if (row === 0) state = step === 3 ? "fixed" : "bad";
  if (row === 1 && index % 4 === 0) state = step === 3 ? "fixed" : "bad";
  if (step === 2 && row !== 0) state = "dim";
  return `<i class="sq-${state}"></i>`;
};

const loopMap = (step, newLook) =>
  newLook
    ? `<div class="loop-map" aria-hidden="true">${Array.from({ length: 72 }, (_, index) => loopSquare(index, step)).join("")}</div>`
    : "";

const CHECK_GROUPS = [
  ["Free check", "One public page in a real browser. No account, nothing stored."],
  ["Site audits", "Up to 1,000 pages on a site you have verified, with a sitemap of up to 50,000 addresses."],
  [
    "What is checked",
    "Rendered pages, links, duplicates, load times, WordPress and online stores, and AI answer readiness."
  ],
  [
    "Repair queue and API",
    "Every problem with its evidence, a fix, an approval step and a rerun, with an API and webhooks for all of it."
  ]
];

const previewFold = (newLook, summary, content) =>
  newLook ? `<details class="fold"><summary>${summary}</summary>${content}</details>` : content;

const METHODOLOGY_COMPARISONS = (origin, ext) => `      <section class="band">
        <h2>Compared with other tools</h2>
        <p>The tools below are good at what they do. Each summary uses the tool's own published claims and prices, checked in December 2026, so check its site for what is current. Our limits apply to every comparison: no ranking or citation guarantees.</p>
      </section>
      <section class="band">
        <h2>Compared with SEOmator</h2>
        <p>SEOmator lists ${ext("https://seomator.com/free-tools", "39 free SEO tools")} with no signup. Its ${ext("https://seomator.com/free-seo-audit-tool", "free SEO audit")} runs a 251-check rule engine across 16 categories and renders JavaScript. Its ${ext("https://seomator.com/geo-audit-tool", "free GEO audit")} crawls up to 50 pages and checks access for 14 AI-specific crawlers including GPTBot, ClaudeBot, and PerplexityBot. There is also an npm CLI (<code>@seomator/seo-audit</code>). For a broad free audit, it is a good choice.</p>
        <p>SEOmator gives you a list of findings. SEO Fix Kit puts each confirmed finding in a repair queue and reruns the audit after your fix ships, so every item ends as fixed, still open, new or regressed. SEOmator's GEO audit reads AI crawler access from robots.txt; our AI Answer Readiness checks the rendered page.</p>
      </section>
      <section class="band">
        <h2>Compared with Volume Nine's GEO Grader</h2>
        <p>Volume Nine, a Denver-based digital marketing agency, publishes the ${ext("https://www.v9digital.com/geo-grader/", "free GEO Grader")}. Its quick facts say it launched in January 2026 and is totally free, and the grader runs at ${ext("https://geo.v9digital.com/grader/", "geo.v9digital.com")}. It scores 60+ signals across six categories: discoverability, structured data, AI readiness, performance, reputation and trust, and LLM-ready content. It reads robots.txt rules to check whether AI and search crawlers are allowed in, and samples ChatGPT, Claude, Gemini, Perplexity, and Grok live during a run.</p>
        <p>The GEO Grader emails a detailed report with actionable to-dos. SEO Fix Kit's audit checks your rendered pages and keeps each confirmed problem in the repair queue until a rerun clears it. Volume Nine's FAQ notes that scores can vary between runs as live conditions change.</p>
      </section>
      <section class="band">
        <h2>Compared with Juma.ai's GEO Audit</h2>
        <p>Juma.ai publishes a ${ext("https://geo.juma.ai/", "free GEO Audit")} with no signup and no card that returns a shareable report. It scores pages with a ${ext("https://geo.juma.ai/methodology", "published open methodology")} of ten weighted dimensions and ranks findings on an impact × effort matrix. The same audit is available through Juma's ${ext("https://juma.ai/mcp", "MCP server")} as a <code>run_geo_audit</code> tool.</p>
        <p>Juma's methodology scores robots.txt crawler access, page HTML, Firecrawl-rendered content, and SERP and AI Overview citations, rather than sampling ChatGPT, Claude, Gemini, or Perplexity live during a run. Juma hands you a ranked report. SEO Fix Kit tracks each confirmed finding in a repair queue and reruns the audit to confirm the fix.</p>
      </section>
      <section class="band">
        <h2>Compared with AEO Engine</h2>
        <p>AEO Engine calls itself a ${ext("https://aeoengine.ai", "human-managed, AI-powered Growth Engine")}. Its ${ext("https://aeoengine.ai/geo-audit", "free GEO audit")} reviews crawlability, schema, content structure, entity clarity, and citation readiness for ChatGPT, Perplexity, Gemini, Claude, and Google AI Overviews. The same page says AEO Engine ${ext("https://aeoengine.ai/geo-audit", "turns GEO audit findings into shipped fixes")}, from schema and crawl access to new content and recurring AI visibility checks. It also offers an ${ext("https://aeoengine.ai/embed/geo-audit?utm_source=embed&utm_medium=widget&utm_campaign=aeo_tools", "embeddable GEO audit widget")}.</p>
        <p>AEO Engine is a service that ships fixes for you. SEO Fix Kit is approval-first: nothing changes on your site until you approve it. You can ship a fix yourself, or let us apply it to your CMS or open a pull request. We never merge code for you, and a rerun confirms every fix.</p>
      </section>
      <section class="band">
        <h2>Compared with Otterly.ai and Peec.ai</h2>
        <p>${ext("https://otterly.ai", "Otterly.ai")} says it is trusted by 40,000+ Marketing Pros worldwide. Its ${ext("https://otterly.ai/pricing", "pricing page")} lists a $29/mo Lite plan with Tracking of 4 AI Search Engines: ChatGPT, Google AI Overviews, Perplexity, MS Copilot, with Claude, Google AI Mode, Gemini as paid add-ons. ${ext("https://peec.ai", "Peec AI")} says it is trusted by 3000+ brands and agencies. Its ${ext("https://peec.ai/pricing", "pricing page")} lists a $80/mo Starter plan (annual, 50 prompts), and its ${ext("https://peec.ai/blog/we-raised-21m-series-a-to-help-brands-win-in-ai-search", "funding announcement")} states a $21M Series A led by Singular, after a Seed led by 20VC, bringing total funding to $29M.</p>
        <p>Otterly.ai and Peec.ai track how a brand shows up in AI search: mentions, position and sentiment. For ongoing AI visibility monitoring, they are good choices. SEO Fix Kit audits the page itself, puts each confirmed problem in a repair queue, and reruns the audit to confirm the fix.</p>
      </section>
      <section class="band">
        <h2>Compared with agents that file GitHub issues</h2>
        <p>SEO Automation Club ${ext("https://seoautomationclub.com/agentic-seo-autonomous-technical-audit-claude-code-github-issues/", "published a teardown")} of a scheduled technical auditor that crawls on a cadence, diffs each run against the previous run, and files GitHub issues only for new findings. Resolved findings close their issue automatically. For engineering teams that want SEO findings in their issue tracker, it is a good pattern.</p>
        <p>That agent files issues with no approval step, no evidence handoff, and no proof receipt after a fix. A rendered-vs-static false alarm still becomes an issue. In SEO Fix Kit's repair queue, nothing moves until the owner approves it, and a rerun issues a proof receipt that says fixed, still open, new or regressed. This comparison covers issue-filing agents, not agents that edit code directly.</p>
      </section>
      <section class="band">
        <h2>Compared with free AI SEO agent skills</h2>
        <p>Free SEO skills you install in an AI agent are useful for quick one-page checks: read a page, spot a missing title, draft a fix. Open-source SEO tooling is good at that, and you should keep using it. Those skills run one prompt at a time and keep nothing between runs.</p>
        <p>SEO Fix Kit handles what needs a server: audits of up to 1,000 pages, a sitemap inventory of up to 50,000 URLs, staged large crawls, a repair queue that keeps approvals and rerun results, implementation notes, and the Fix Pack. For one page, the <a href="${origin}/check">page check</a> is free with no account. For a whole site, see <a href="${origin}/pricing">pricing</a>.</p>
      </section>`;

function methodologyHtml(origin, env = {}, { newLook = false } = {}) {
  const engines = trackedEnginesText(env);
  const ext = (href, text) => `<a href="${href}" rel="nofollow noopener" target="_blank">${text}</a>`;
  const comparisons = METHODOLOGY_COMPARISONS(origin, ext);
  const comparisonCount = (comparisons.match(/<h2>Compared with /g) || []).length;
  return publicProductPageHtml({
    origin,
    path: "/methodology",
    title: "How SEO Fix Kit works",
    description:
      "How SEO Fix Kit audits a site: real-browser rendering, a repair queue of confirmed problems, and reruns that mark each one fixed. Plus what it does not do.",
    eyebrow: "How it works",
    heading: "How SEO Fix Kit works",
    lead: "Every audit loads your pages in a real browser, keeps only the problems it has evidence for, and runs the same checks again after you ship a fix. It changes your site only when you approve a fix.",
    body: `
      <section class="band${newLook ? " loop-band" : ""}">
        <h2>The audit loop</h2>
        <div class="grid three">
          <article class="panel proof">${loopMap(1, newLook)}<strong>1. Render</strong><p>We fetch the raw HTML and load the page in Chromium. If the rendered page already has what the raw HTML seems to be missing, the warning is dropped.</p></article>
          <article class="panel proof">${loopMap(2, newLook)}<strong>2. Queue</strong><p>Each confirmed problem goes into the repair queue with its severity, the evidence, a suggested fix and a check you can rerun.</p></article>
          <article class="panel proof">${loopMap(3, newLook)}<strong>3. Rerun</strong><p>Reruns and weekly monitoring set the status of every item: fixed, still open, new or regressed.</p></article>
        </div>
      </section>
      <section class="band">
        <h2>What it checks today</h2>${
          newLook
            ? `
        <dl class="check-groups">${CHECK_GROUPS.map(([name, text]) => `<div><dt>${name}</dt><dd>${text}</dd></div>`).join("")}</dl>`
            : ""
        }
        ${previewFold(
          newLook,
          "The full list",
          `<ul class="check-list">
          <li>One-page checks with the <a href="${origin}/check">free page check</a>, with no account and nothing stored. You get the rendered evidence, the false alarms that were ruled out, and the real problems with fixes.</li>
          <li>Site audits of up to 1,000 pages for sites you have verified. Before verification, you can run a one-page audit.</li>
          <li>Rendered page checks, a sitemap inventory of up to 50,000 URLs, internal links and duplicate content, page load waterfalls, WordPress and online store checks, AI Answer Readiness, draft-only growth briefs, competitor homepage comparisons, and imports of your backlink, local and keyword data.</li>
          <li>A repair queue on every report: evidence, status, draft actions, approvals, implementation notes for your developer, confirmation after each rerun, and teammate assignment. Reports with real problems offer the Fix Pack.</li>
          <li>A developer API and webhooks for audits, reports and the repair queue.</li>
        </ul>`
        )}
        <p><a class="cta" href="${origin}/check">Check a page</a></p>
      </section>
      <section class="band" id="ai">
        <h2>Where we use AI</h2>${
          newLook
            ? `
        <p class="ai-lede"><strong>No AI decides what is wrong. </strong>Every problem comes from a fixed, published check run on your rendered pages, with the evidence attached.</p>`
            : ""
        }
        ${previewFold(
          newLook,
          "Where else we use AI",
          `<ul class="check-list">
          <li><strong>Not for findings.</strong> Every audit problem comes from a fixed, published check run against your rendered pages, with the evidence attached. No AI decides what is wrong.</li>
          <li><strong>Writing you approve.</strong> Ad drafts and other suggested text are written by an AI model (Anthropic's Claude). They are labelled AI-generated in the app and inside downloaded files, and nothing reaches your site or ad account until you review and approve it.</li>
          <li><strong>Translation.</strong> Translated screens and reports are machine-translated, and say so. Evidence, URLs and code stay exactly as they are on your site.</li>
          <li><strong>AI answer tracking.</strong> ${engines ? `AI visibility asks ${engines} your questions` : "AI visibility asks AI answer engines your questions"} and shows their answers as they gave them, so you can see what they say about you.</li>
          <li><strong>People, not bots, answer support.</strong> The support chat is answered by a person.</li>
          <li><strong>Your data stays yours.</strong> We never train AI on your data. ${AI_GOOGLE_DATA_SHORT}, and never for training.</li>
        </ul>`
        )}
      </section>
      <section class="band">
        <h2>What it does not do</h2>
        <div class="grid two">
          <article class="panel"><strong>Readiness is not a citation promise</strong><p>AI Answer Readiness is worked out from your rendered pages, schema, canonicals, links, sitemap and optional llms.txt. AI visibility tracking on Pro and Agency Workspace shows what engines say today; neither promises a citation.</p></article>
          <article class="panel"><strong>No hidden site writes</strong><p>Nothing changes on your site unless you ask. CMS fixes are previewed before you apply them and can be undone, and GitHub fixes arrive as a pull request you review and merge.</p></article>
          <article class="panel"><strong>No backlink index of our own</strong><p>Backlink data comes from DataForSEO, the rows you import or your own Bing Webmaster Tools data. SEO Fix Kit does not crawl the web for links and does not replace Ahrefs, Semrush or other backlink databases.</p></article>
          <article class="panel"><strong>Large crawls are early access</strong><p>50,000-page rendered crawls run in stages over days or weeks. We do not call one complete until every batch has page-level evidence.</p></article>
        </div>
      </section>
      <section class="band">
        <h2>When a fix counts as done</h2>
        <p>A problem is closed only when the report names it, shows the evidence, gives a concrete fix, and a rerun passes the same check. Rankings, traffic, indexing, citations and revenue are never guaranteed.</p>
      </section>
      <section class="band">
        <h2>Why there is a repair queue</h2>
        <p>Most SEO audits end at a long list. Every item is marked high priority, nobody owns it after delivery, and the fixes never ship. Free tools now render pages and compare raw HTML with the rendered page too, so finding problems is no longer the hard part.</p>
        <p>The repair queue keeps each confirmed problem, who owns it, whether it is approved, and whether a rerun confirmed the fix. It carries over from one report to the next, so the list does not reset every time you scan.</p>
      </section>
${
  newLook
    ? `<details class="fold"><summary>How SEO Fix Kit compares with other tools (${comparisonCount - 1})</summary>${comparisons}<p class="fold-link"><a href="/vs">All comparisons with other SEO tools</a></p></details>`
    : comparisons
}
    `
  });
}

const PRICING_FEATURES = [
  { label: "Real-browser audit, false alarms filtered out", all: true },
  { label: "Pages per standard audit", all: "Up to 1,000" },
  { label: "Score and problem counts by severity and area", all: true },
  {
    label: "Every problem with its page, evidence, fix and AI fix prompt",
    values: (teaser) => ({
      free: !teaser,
      fix_pack: "This report",
      proof_monitoring: "Every report",
      agency_workspace: "Every report"
    })
  },
  {
    label: "Fix files: code for every page, sitemap, robots.txt, llms.txt and a task spreadsheet",
    values: () => ({ fix_pack: "This report", proof_monitoring: "Every report", agency_workspace: "Every report" })
  },
  { label: "Guided repair pass: we go through the fixes with you", values: () => ({ fix_pack: true }) },
  {
    label: "How long reports are kept",
    values: () => ({
      free: "30 days",
      fix_pack: "That report, for good",
      proof_monitoring: "12 months",
      agency_workspace: "12 months"
    })
  },
  {
    label: "Compare any two kept reports of a site",
    values: () => ({ proof_monitoring: true, agency_workspace: true })
  },
  { label: "Score trend for each site over 12 months, even after full reports expire", all: true },
  {
    label: "Weekly reruns on verified sites",
    values: (teaser) => ({
      ...(teaser ? {} : { free: "5 sites", fix_pack: "5 sites" }),
      proof_monitoring: "5 sites",
      agency_workspace: "25 sites"
    })
  },
  {
    label: "Downtime alerts every 15 minutes on those sites",
    values: () => ({ proof_monitoring: true, agency_workspace: true })
  },
  {
    label: "Your logo, colours and domain on client reports",
    values: () => ({ agency_workspace: true })
  },
  {
    label: "Lead-capture audit widget",
    values: () => ({ agency_workspace: true })
  },
  { label: "Custom report domains", values: () => ({ agency_workspace: "3" }) },
  {
    label: "Sites you can add",
    values: () => ({ free: "5", fix_pack: "5", proof_monitoring: "5", agency_workspace: "25" })
  },
  {
    label: "One-click fixes in your CMS, previewed first and undoable",
    tableOnly: true,
    values: () => ({ fix_pack: "This report", proof_monitoring: "Every report", agency_workspace: "Every report" })
  },
  {
    label: "Backlinks: authority score, referring domains and the link gap against competitors",
    tableOnly: true,
    on: (pricing) => Boolean(pricing.backlinksOn),
    values: () => ({ free: "Score and counts", fix_pack: true, proof_monitoring: true, agency_workspace: true })
  },
  {
    label: "Alerts in Slack, Microsoft Teams, Discord or Google Chat",
    tableOnly: true,
    values: () => ({ proof_monitoring: true, agency_workspace: true })
  },
  { label: "API, MCP server for AI agents, CLI and SDKs", tableOnly: true, all: true },
  { label: "Webhooks for every event, for Zapier, n8n or your own code", tableOnly: true, all: true }
];

const SUBSCRIPTION_KEYS = [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE];

function featureValue(feature, planKey, teaser) {
  if (feature.all !== undefined) return feature.all;
  return feature.values?.(teaser)[planKey] || false;
}

function pricingCheck(value) {
  if (typeof value === "string") return escapeHtml(value);
  return value
    ? `<span class="tick" aria-label="Included">✓</span>`
    : `<span class="dash" aria-label="Not included">–</span>`;
}

function earlyBirdLine(offer) {
  if (!offer) return "";
  return `<p class="plan-early"><span class="plan-early-badge">Early bird: save ${offer.savePercent}%</span> Regular price <s>${escapeHtml(offer.regularPrice)}</s>. Offer ends ${escapeHtml(offer.endsLabel)}.</p>`;
}

const QUOTES_STYLE = `
      .quotes { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); }
      .quote { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); display: grid; gap: 12px; margin: 0; padding: 24px; }
      .quote blockquote { margin: 0; }
      .quote p { color: var(--ink); font-size: 17px; line-height: 1.55; margin: 0; }
      .quote footer { color: var(--ink-muted); display: flex; flex-wrap: wrap; font-size: 14px; gap: 4px 12px; justify-content: space-between; }
      .quote-score { color: var(--accent); font-variant-numeric: tabular-nums; font-weight: 600; }`;

function caseStudyBandHtml(origin, { newLook = false } = {}) {
  return `
      <section class="band${newLook ? " case-band" : ""}" aria-labelledby="case-title">${
        newLook
          ? `
        <p class="case-figure" aria-hidden="true"><span>${PROOF_CASE.before.score}</span><span class="case-arrow">→</span><span>${PROOF_CASE.after.score}</span></p>`
          : ""
      }
        <h2 id="case-title">Case study: ${PROOF_CASE.before.score} to ${PROOF_CASE.after.score} in two fixes</h2>
        <p>A portfolio site had ${PROOF_CASE.before.findings} problems. Two small, owner-approved changes fixed all of them, and the same audit ran before and after each one.</p>
        <p><a href="${origin}/proof">Read the case study</a></p>
      </section>`;
}

function customerQuotesHtml(quotes = [], more = "") {
  if (!quotes.length) return "";
  return `
      <section class="band" aria-labelledby="quotes-title">
        <h2 id="quotes-title">What customers say</h2>
        <div class="quotes">${quotes
          .map(
            (item) => `
          <figure class="quote">
            <blockquote><p>“${escapeHtml(item.quote)}”</p></blockquote>
            <footer><figcaption>${escapeHtml(item.name || "A customer")}</figcaption>${
              item.from !== null && item.to !== null && item.to > item.from
                ? `<span class="quote-score">Score ${item.from} → ${item.to}</span>`
                : ""
            }</footer>
          </figure>`
          )
          .join("")}
        </div>
        <p class="plan-note">Real answers from customers who agreed to be quoted, shown unedited after a rerun confirmed their fixes.</p>${more}
      </section>`;
}

const trialLabel = (plan) => `How the ${plan.trialDays}-day free trial works`;

function trialTimelineHtml(plan) {
  const steps = trialTimeline({ days: plan.trialDays, price: plan.price, cadence: plan.cadence });
  return `<ol class="trial-timeline" aria-label="${trialLabel(plan)}">${steps
    .map((step) => `<li><strong>${escapeHtml(step.when)}</strong> <span>${escapeHtml(step.what)}</span></li>`)
    .join("")}</ol>
          <p class="plan-annual">Card required. One trial per account, for accounts that haven’t had a plan before.</p>`;
}

const trialStripHtml = (plan) =>
  plan
    ? `
      <section class="trial-strip" aria-label="${trialLabel(plan)}"><p class="trial-strip-title">${trialLabel(plan)}</p>${trialTimelineHtml(plan)}</section>`
    : "";

const COMPARE_GROUPS = [
  [
    "Audits and reports",
    [
      "Pages per standard audit",
      "Score and problem counts",
      "Every problem with its page",
      "How long reports are kept",
      "Real-browser audit",
      "Compare any two kept reports",
      "Score trend",
      "Sites you can add",
      "Large rendered crawls"
    ]
  ],
  ["Fixes", ["Fix files", "Guided repair pass", "One-click fixes", "Fixes opened as a GitHub pull request"]],
  ["Monitoring", ["Weekly reruns", "Downtime alerts", "Alerts in Slack"]],
  ["AI and keywords", ["AI answer tracking", "Daily keywords", "Backlinks"]],
  ["Agency", ["Your logo", "Lead-capture audit widget", "Custom report domains", "Teammates"]],
  ["Connections", ["Search Console", "Bing Webmaster Tools", "API, MCP server", "Webhooks"]]
];

function groupedFeatures(features) {
  const used = new Set();
  const groups = COMPARE_GROUPS.map(([title, prefixes]) => [
    title,
    prefixes.flatMap((prefix) => {
      const feature = features.find((item) => !used.has(item) && item.label.trim().startsWith(prefix));
      if (!feature) return [];
      used.add(feature);
      return [feature];
    })
  ]);
  groups.push(["More", features.filter((feature) => !used.has(feature))]);
  return groups.filter(([, picked]) => picked.length);
}

function pricedHeading(plan) {
  const price = String(plan.price ?? "").trim();
  if (!/\d/.test(price)) return plan.price;
  if (/month/i.test(plan.cadence)) return `${price} a month`;
  if (/one-time|once/i.test(plan.cadence)) return `${price} once`;
  if (/year/i.test(plan.cadence)) return `${price} a year`;
  return plan.price;
}

function planPackagingLines(key, packaging) {
  const lines = [];
  if (key === "proof_monitoring" && packaging.proSeats) {
    lines.push(`Invite ${packaging.proSeats} ${packaging.proSeats === 1 ? "teammate" : "teammates"}.`);
  }
  if (key === "agency_workspace" && packaging.invoiceEmail) {
    lines.push(
      `Prefer to pay yearly by invoice or bank transfer? Email <a href="mailto:${escapeHtml(packaging.invoiceEmail)}">${escapeHtml(packaging.invoiceEmail)}</a>.`
    );
    return lines.map((line) => `<p class="plan-annual">${line}</p>`).join("");
  }
  return lines.map((line) => `<p class="plan-annual">${escapeHtml(line)}</p>`).join("");
}

function yearlyLink(origin, plan, line) {
  const href = String(plan.cta?.href || "");
  if (!href.includes("interval=month")) return line;
  return `<a href="${escapeHtml(`${origin}${href.replace("interval=month", "interval=year")}`)}">${line}</a>`;
}

function pricingHtml(origin, pricing = publicPlans(), quotes = [], { newLook = false } = {}) {
  const { teaser, plans } = pricing;
  const packaging = pricing.packaging || {};
  const features = [
    ...PRICING_FEATURES.filter((feature) => !feature.on || feature.on(pricing)),
    ...(pricing.extras || []).map((extra) => ({
      label: extra.label,
      tableOnly: Boolean(extra.tableOnly),
      values: () => extra.values
    })),
    {
      label: "Teammates",
      tableOnly: true,
      values: () => ({
        ...(packaging.proSeats ? { proof_monitoring: String(packaging.proSeats) } : {}),
        agency_workspace: String(PAID_AGENCY_LIMITS.teamSeats)
      })
    }
  ];
  const fixPack = plans.find((plan) => plan.key === "fix_pack");
  const yearlyOn = plans.some((plan) => plan.annual);
  const featuredAt = plans.findIndex((plan) => plan.featured);
  const primaryAt =
    !newLook || featuredAt >= 0
      ? -1
      : Math.max(
          0,
          plans.findIndex((plan) => plan.badge)
        );
  const trialPlan = newLook ? plans.find((plan) => plan.trialDays) : null;
  const ctaLabel = (label) => (newLook && label.trim() === "Choose Agency Workspace" ? "Choose Agency" : label);
  const cards = plans
    .map(
      (plan, index) => `
        <article class="plan${plan.featured ? " featured" : ""}">
          ${plan.badge ? `<p class="plan-badge">${escapeHtml(plan.badge)}</p>` : ""}
          <h2>${escapeHtml(plan.name)}</h2>
          <p class="plan-price">${plan.price ? `<strong>${escapeHtml(plan.price)}</strong>` : ""}<span>${escapeHtml(plan.cadence)}</span></p>
          ${earlyBirdLine(plan.earlyBird)}
          ${plan.annual ? `<p class="plan-annual">${yearlyLink(origin, plan, `Or ${escapeHtml(plan.annual.price)} a year${plan.annual.perMonth ? ` (${escapeHtml(plan.annual.perMonth)} a month)` : ""}${plan.annual.savePct ? `, ${plan.annual.savePct}% less than monthly` : ""}.`)}</p>` : ""}
          <p class="plan-summary">${escapeHtml(plan.summary)}</p>
          ${planPackagingLines(plan.key, packaging)}
          ${plan.key === "agency_workspace" ? agencyBookingForm(origin, packaging.agencyBooking, { id: "pricing-agency-call" }) : ""}
          <a class="btn ${plan.featured || index === primaryAt ? "btn-primary" : "btn-secondary"}" href="${escapeHtml(`${origin}${plan.cta.href}`)}">${escapeHtml(ctaLabel(plan.cta.label))}</a>
          ${plan.trialDays && plan !== trialPlan ? trialTimelineHtml(plan) : ""}
          <p class="plan-includes">${plan.key === "free" ? "Includes:" : "Adds to the free audit:"}</p>
          <ul>
            ${features
              .filter((feature) => !feature.tableOnly)
              .flatMap((feature) => {
                const value = featureValue(feature, plan.key, teaser);
                const free = featureValue(feature, "free", teaser);
                if (!value || (plan.key !== "free" && (free === true || value === free))) return [];
                return [typeof value === "string" ? `${feature.label}: ${value.toLowerCase()}` : feature.label];
              })
              .map((line) => `<li>${escapeHtml(line)}</li>`)
              .join("")}
          </ul>
        </article>`
    )
    .join("");
  const shownAt = featuredAt >= 0 ? featuredAt : 0;
  const off = (index) => (newLook && index !== shownAt ? ' class="compare-off"' : "");
  const row = (feature) => `
            <tr>
              <th scope="row">${escapeHtml(feature.label)}</th>
              ${plans.map((plan, index) => `<td${off(index)}>${pricingCheck(featureValue(feature, plan.key, teaser))}</td>`).join("")}
            </tr>`;
  const rows = newLook ? "" : features.map(row).join("");
  const groupedRows = newLook
    ? groupedFeatures(features.filter((feature) => plans.some((plan) => featureValue(feature, plan.key, teaser))))
        .map(
          ([title, picked]) => `
            <tbody class="compare-group">
            <tr><th scope="colgroup" colspan="${plans.length + 1}">${escapeHtml(title)}</th></tr>${picked.map(row).join("")}
            </tbody>`
        )
        .join("")
    : "";
  const compareTable = newLook
    ? `<div class="compare-picker" role="group" aria-label="Show one plan">${plans
        .map(
          (plan, index) =>
            `<button type="button" aria-pressed="${index === shownAt}">${escapeHtml(String(plan.name).trim())}</button>`
        )
        .join("")}</div>
        <table class="compare" data-grouped="true">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Feature</span></th>
                ${plans.map((plan, index) => `<th scope="col"${off(index)}>${escapeHtml(plan.name)}<span>${escapeHtml(pricedHeading(plan))}</span></th>`).join("")}
              </tr>
            </thead>${groupedRows}
          </table>`
    : "";
  const fixPackLine = fixPack?.price ? `Fixes are ${fixPack.price} per report.` : "";
  const region = pricing.region || null;
  const offers = (region ? [] : plans).flatMap((plan) => {
    const amount = /^\$(\d+(?:\.\d{1,2})?)$/.exec(String(plan.price || "").trim());
    if (!amount) return [];
    return [
      {
        "@type": "Offer",
        name: plan.name,
        description: plan.short || plan.summary,
        price: amount[1],
        priceCurrency: "USD",
        url: `${origin}/pricing`,
        availability: "https://schema.org/InStock"
      }
    ];
  });
  return publicProductPageHtml({
    origin,
    path: "/pricing",
    structuredData: [
      serviceLd(
        origin,
        "Website and AI search audits that load every page in a real browser, list each problem with its evidence and fix, and rerun to confirm it.",
        offers
      )
    ],
    title: "Pricing: free audit, Fix Pack and plans",
    description: teaser
      ? "A free SEO audit shows your score and names every problem it found. Unlock one report with a Fix Pack, or every report with a plan."
      : "Free page checks and free site audits. The Fix Pack is offered only when a report finds real problems.",
    eyebrow: "Pricing",
    heading: teaser ? "See what’s wrong for free. Pay to see how to fix it." : `Audits are free. ${fixPackLine}`.trim(),
    lead: teaser
      ? "The free audit loads up to 1,000 pages in a real browser and shows your score and names every problem it found, by severity and area. Unlock a report to see the pages, the evidence and the fix for each one."
      : "Check a page or audit up to 1,000 pages free. When a report finds real problems, the Fix Pack gives you every fix as ready-to-ship files, a guided repair pass and the rerun that confirms it.",
    body: `
      <section class="plans" id="plans" aria-label="Plans">${cards}
      </section>${trialStripHtml(trialPlan)}
      ${fixPack && plans.some((plan) => plan.key === "proof_monitoring") ? `<p class="plan-note plan-chooser">Fixing one site once? A Fix Pack unlocks that report for good, with no subscription. Auditing again after every change? Pro unlocks every report you run.</p>` : ""}
      <p class="plan-note">${region ? `Prices adjusted for ${escapeHtml(region.name)}, for billing addresses there. ` : "Prices are in US dollars. "}Checkout shows the final price in your currency, with any local tax, before you pay.${pricing.pricesUpdatedOn ? ` Plans last updated on ${escapeHtml(longDate(pricing.pricesUpdatedOn))}.` : ""}</p>
      <p class="plan-note">${SUPPORT_REPLY_PROMISE.general}</p>
      ${!newLook || plans.some((plan) => SUBSCRIPTION_KEYS.includes(plan.key)) ? `<p class="plan-note">Your first plan payment is refundable in full within 14 days. Cancel any time under Billing.</p>` : ""}
      ${packaging.dataCredits ? `<p class="plan-note">Need more rank checks, AI answers, research, competitor ads or AI drafts this month? Top up paid data from Billing. It’s a one-time payment, not a subscription.</p>` : ""}
      ${packaging.nonprofit ? `<p class="plan-note">Students, schools and nonprofits can ask for a discount on Pro. Sign in and ask under Billing.</p>` : ""}
      <section class="band">
        <h2>Compare plans</h2>
        ${
          compareTable ||
          `<table class="compare">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Feature</span></th>
                ${plans.map((plan) => `<th scope="col">${escapeHtml(plan.name)}<span>${escapeHtml(plan.price)}</span></th>`).join("")}
              </tr>
            </thead>
            <tbody>${rows}
            </tbody>
          </table>`
        }
      </section>${
        quotes.length
          ? customerQuotesHtml(
              quotes,
              newLook
                ? `\n        <p><a href="${origin}${PROOF_LINK.href}">${escapeHtml(PROOF_LINK.label)}</a></p>`
                : ""
            )
          : caseStudyBandHtml(origin, { newLook })
      }
    `,
    nextSteps: !newLook,
    faq: [
      {
        q: "When do I pay?",
        a: teaser
          ? "Only when you want the details. The audit is free and shows your score and names every problem it found. To see the pages, evidence and fix for each one, unlock that report with a Fix Pack, or choose a plan that unlocks every report. Either way, the final price including any local tax is shown at checkout before you pay."
          : "Only if you buy a Fix Pack or a plan. Page checks and site audits are free. For a Fix Pack or a plan, the final price including any local tax is shown at checkout before you pay."
      },
      {
        q: "Who processes payment?",
        a: "Dodo Payments handles checkout as merchant of record: cards, local taxes and receipts. We never see or store your card details."
      },
      ...(packaging.vatInvoices
        ? [
            {
              q: "Can I get a VAT or GST invoice?",
              a: `Yes. ${VAT_INVOICE_LINE} Add your business name and tax ID at checkout.`
            }
          ]
        : []),
      {
        q: "Can I cancel or get a refund?",
        a: `Yes. Pro and Agency Workspace ${yearlyOn ? "renew monthly or yearly, whichever you chose" : "renew monthly (yearly billing is coming soon)"}, and you can cancel any time under Billing. When you cancel, you can choose to pause instead. New Pro customers start with a free trial, and cancelling before it ends costs nothing. Your first plan payment is refundable in full within 14 days, and so is a Fix Pack whose repair pass hasn’t started. The terms page has the details.`
      },
      {
        q: "Do you guarantee rankings or traffic?",
        a: "No. We show what is broken, help you fix it, and rerun the same audit to confirm the fix. No ranking or traffic guarantee is made."
      },
      {
        q: "Will you change my site?",
        a: "Only when you say so. You approve each fix before anything changes on your site, and a CMS change can be undone. Then we rerun the audit to confirm."
      },
      {
        q: "How is this different from tools where an AI agent applies every fix in one command?",
        a: "One-command tools let your AI agent apply every fix automatically. That is fast. The Fix Pack is slower and more careful: every fix comes with evidence from a real browser, you approve each one before anything changes, and a rerun shows what actually got fixed."
      },
      {
        q: "Is monitoring included?",
        a: teaser
          ? "With Pro or Agency Workspace. Verified sites get a weekly rerun, with a list of what got fixed, what is still open and what is new, and a check every 15 minutes that emails you if a site goes down. A Fix Pack reruns its report every few days for 30 days to confirm the fixes."
          : "Yes. Every account gets a weekly rerun on up to 5 verified sites, with a list of what got fixed, what is still open and what is new."
      },
      {
        q: "Where are branded reports and the audit widget?",
        a: "Branded client reports, custom report domains and the lead-capture audit widget come with Agency Workspace."
      }
    ],
    extraStyle: `${QUOTES_STYLE}
      .plans { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); margin: 0 0 16px; }
      .plan-note { color: var(--ink-muted); font-size: 14px; margin: 0 0 48px; }
      .plan-chooser { color: var(--ink); font-size: 16px; margin-bottom: 16px; }
      .plan { align-content: start; background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-sm); display: grid; gap: 16px; padding: 28px 24px; position: relative; min-width: 0; }
      .plan.featured { background: linear-gradient(180deg, var(--accent-surface), transparent 45%), var(--card-bg); border-color: var(--line-accent); box-shadow: var(--shadow-accent); }
      .plan h2 { font-size: 20px; margin: 0; }
      .plan-badge { background: var(--accent); border-radius: 999px; color: var(--accent-ink); font-size: 12px; font-weight: 600; justify-self: start; margin: 0; padding: 4px 10px; position: absolute; right: 20px; top: 24px; }
      .plan:not(.featured) .plan-badge { background: var(--line); color: var(--ink); }
      .plan-price { display: grid; gap: 4px; margin: 0; }
      .plan-price strong { color: var(--ink); font-size: 44px; letter-spacing: -0.03em; line-height: 1; }
      .plan-price span { color: var(--ink-muted); font-size: 14px; }
      .plan-summary { margin: 0; min-height: 104px; }
      .plan-annual { color: var(--ink-soft); font-size: 14px; margin: 0; }
      .trial-timeline { border-left: 2px solid var(--line-accent); display: grid; gap: 6px; list-style: none; margin: 4px 0 0; padding: 0 0 0 12px; }
      .plan .trial-timeline li { color: var(--ink-soft); font-size: 14px; line-height: 1.45; padding-left: 0; }
      .plan .trial-timeline li::before { content: none; }
      .trial-timeline strong { color: var(--ink); font-weight: 600; margin-right: 4px; }
      .plan-early { color: var(--ink-soft); font-size: 14px; line-height: 1.5; margin: 0; }
      .plan-early-badge { background: var(--accent); border-radius: 999px; color: var(--accent-ink); display: inline-block; font-size: 13px; font-weight: 700; margin: 0 6px 4px 0; padding: 3px 10px; }
      .plan-early s { color: var(--ink-muted); }
      .plan .btn { width: 100%; }
      .plan-includes { border-top: 1px solid var(--line); color: var(--ink); font-size: 14px; font-weight: 600; margin: 4px 0 0; padding-top: 20px; }
      .plan ul { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
      .plan li { font-size: 15px; line-height: 1.5; padding-left: 26px; position: relative; }
      .plan li::before { color: var(--accent); content: "✓"; font-weight: 700; left: 0; position: absolute; }
      .compare { border-collapse: collapse; table-layout: fixed; width: 100%; }
      .compare th:first-child { width: 36%; }
      .compare th, .compare td { border-bottom: 1px solid var(--line); font-size: 15px; padding: 14px 12px; text-align: center; }
      .compare thead th { color: var(--ink); font-weight: 600; vertical-align: bottom; }
      .compare thead th span { color: var(--ink-muted); display: block; font-size: 13px; font-weight: 500; margin-top: 2px; }
      .compare tbody th { color: var(--ink-soft); font-weight: 500; text-align: left; }
      .compare td { color: var(--ink-soft); }
      .compare .tick { color: var(--accent); font-weight: 700; }
      .compare .dash { color: var(--ink-muted); }
      @media (max-width: 900px) { .plan-summary { min-height: 0; } }
      @media (max-width: 600px) { .compare th, .compare td { font-size: 12px; overflow-wrap: anywhere; padding: 10px 3px; } .compare th:first-child { width: 30%; } .compare thead th span { font-size: 11px; } }
    `
  });
}

const nextLinkItem = (attrs, label) =>
  `<li><a${attrs}>${label}<span class="next-arrow" aria-hidden="true">→</span></a></li>`;

const startBand = (origin, label, newLook) =>
  newLook
    ? `
      <section class="band">
        <h2>Start with one page</h2>
        <ul class="next-links">${nextLinkItem(` class="cta" href="${origin}/check"`, label)}${nextLinkItem(` href="${origin}/demo"`, "See a sample report")}${nextLinkItem(` href="${origin}/methodology"`, "How it works")}${nextLinkItem(` href="${origin}/pricing"`, "Pricing")}</ul>
      </section>`
    : `
      <section class="band">
        <h2>Start with one page</h2>
        <p><a class="cta" href="${origin}/check">${label}</a></p>
        <p><a href="${origin}/demo">See a sample report</a> · <a href="${origin}/methodology">How it works</a> · <a href="${origin}/pricing">Pricing</a></p>
      </section>`;

const verdictClass = (verdict) =>
  `verdict verdict-${verdict === "Real problem" ? "bad" : verdict === "False alarm" ? "alarm" : "ok"}`;

const exampleCardCell = (text, index, cells, verdict, heads) => {
  const last = index === cells.length - 1;
  const muted = !last && cells.length > 1 && text !== cells[cells.length - 1];
  const tone = last && verdict === "Real problem" ? "is-bad" : muted ? "is-raw" : "";
  return `<td class="${tone}" data-head="${escapeHtml(heads[index])}">${escapeHtml(text)}</td>`;
};

const exampleCardHtml = ({ label, title, heads, rows, note }) => {
  const body = rows
    .map(([name, ...rest]) => {
      const cells = rest.slice(0, -1);
      const verdict = rest[rest.length - 1];
      return `<tr><th scope="row">${escapeHtml(name)}</th>${cells
        .map((text, index) => exampleCardCell(text, index, cells, verdict, heads))
        .join("")}<td class="${verdictClass(verdict)}">${escapeHtml(verdict)}</td></tr>`;
    })
    .join("");
  const headCells = heads.map((text) => `<th scope="col">${escapeHtml(text)}</th>`).join("");
  return `<section class="check-example" aria-label="Example result"><p class="check-example-label">${escapeHtml(label)}</p><h2>${escapeHtml(title)}</h2><div class="check-example-scroll"><table><thead><tr><th scope="col"><span class="sr-only">What was checked</span></th>${headCells}</tr></thead><tbody>${body}</tbody></table></div><p class="check-example-note">${escapeHtml(note)}</p></section>`;
};

const CHECK_EXAMPLE = {
  label: "Example result · a product page built with JavaScript",
  title: "What a simple crawler reads, next to what the browser shows",
  heads: ["Raw HTML", "Real browser", "Verdict"],
  rows: [
    ["Main heading", "Missing", "Present", "False alarm"],
    ["Words on the page", "41", "1,284", "False alarm"],
    ["Internal links", "3", "48", "False alarm"],
    ["Title", "Present", "Present", "No problem"],
    ["Price in the schema", "Missing", "Missing", "Real problem"]
  ],
  note: "A raw-HTML scanner would raise three warnings here: no heading, too few words and too few links. The real browser shows all three are false alarms. One real problem is left: the price is missing from the schema, and the check gives the markup to add."
};

const checkExampleHtml = () => exampleCardHtml(CHECK_EXAMPLE);

const SMALL_BUSINESS_EXAMPLE = {
  label: "Example result · a small furniture shop",
  title: "A checklist says fix it. The page says otherwise.",
  heads: ["A checklist says", "The loaded page shows", "Verdict"],
  rows: [
    ["Home page", "Add a main heading", "“Handmade oak tables”", "False alarm"],
    ["Shop page", "Add more text", "1,284 words", "False alarm"],
    ["Contact page", "Add your opening hours", "Hours shown", "False alarm"],
    ["6 product pages", "Write a meta description", "Missing", "Real problem"]
  ],
  note: "Three of the four items a generic checklist would hand you are already fine once the page loads. The one real problem goes into your report with the pages it affects, a fix and a rerun to confirm it."
};

const smallBusinessSeoAuditHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    afterHero: newLook ? exampleCardHtml(SMALL_BUSINESS_EXAMPLE) : "",
    path: "/small-business-seo-audit",
    title: "Small Business SEO Audit",
    description:
      "An SEO audit for small business sites: check one page free, see the evidence behind each problem, and pay for repairs only when something real needs a fix.",
    eyebrow: "Small business SEO audit",
    heading: "An SEO audit that shows its evidence.",
    lead: "Most audit tools hand small businesses a long list of red flags and a generic checklist. SEO Fix Kit checks one page free, shows the rendered evidence behind each problem, and only queues a fix when the page a visitor sees is actually wrong.",
    softwareDescription:
      "SEO audit software for small business sites that loads pages in a real browser, lists confirmed problems with fixes, and reruns the audit to confirm repairs.",
    body: `
      <section class="band">
        <h2>What you get from an audit</h2>
        <ul class="check-list">
          <li>For each page, the first thing that fails, with evidence you can open and check yourself.</li>
          <li>Which problems are real, and which are false alarms caused by JavaScript the scanner did not run.</li>
          <li>A plain repair brief for each problem: priority, effort, and a check you can rerun after the change ships.</li>
          <li>After a rerun, each problem is marked fixed, still open, new or regressed.</li>
        </ul>
      </section>
      <section class="grid three" aria-label="How to start">
        <article class="panel proof"><strong>Free one-page check</strong><p>Paste a public URL into the <a href="/check">free page check</a>. You get the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, no email, nothing stored.</p></article>
        <article class="panel"><strong>Audit your whole site</strong><p>Sign in with an emailed link to run audits. Once you verify the site, each audit can cover up to 1,000 pages.</p></article>
        <article class="panel"><strong>Fix Pack when you need it</strong><p>One repair pass on one report, plus one rerun after the fixes ship. You see the price at checkout before you pay.</p></article>
      </section>
      <section class="band">
        <h2>Why evidence beats a checklist</h2>
        <p>A generic audit can tell you to “add an H1” on a page that already has one once it loads. SEO Fix Kit opens the page in a real browser, compares the raw HTML with the rendered page, and keeps that item off your list. Every report works the same way: render, confirm, queue, rerun.</p>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim to audit your site: it describes the product. The free check covers one public page at one moment. Full site audits need an account. SEO Fix Kit does not replace Ahrefs or Semrush, and never guarantees rankings, traffic, indexing or revenue.</p>
      </section>${startBand(origin, "Check a page", newLook)}
    `,
    faq: [
      {
        q: "Can I check my site for free before signing up?",
        a: "Yes. The one-page check at /check loads one public URL in a real browser and shows the evidence and any problems it finds. No account, no email, nothing stored."
      },
      {
        q: "What does the Fix Pack include?",
        a: "One repair pass on one saved report, plus one rerun after your fixes ship. You see the price at checkout before you pay. No ranking, traffic or revenue promise is made."
      },
      {
        q: "Do I need to verify my site first?",
        a: "Not for a one-page audit. Once you verify the site, each audit can cover up to 1,000 pages."
      },
      {
        q: "Will SEO Fix Kit guarantee my rankings?",
        a: "No. A report shows what the crawl and the browser could see at the time of the audit. Rankings, traffic, indexing and revenue are never guaranteed."
      }
    ]
  });

const SPLIT_VIEW = `<section class="split-view" aria-label="The same page, read two ways"><figure class="split-pane split-raw"><p class="split-title">Raw HTML, what a scanner and most AI crawlers read</p><pre>&lt;body&gt;
  &lt;div id="root"&gt;
    Loading…
  &lt;/div&gt;
  &lt;script src="/app.js"&gt;&lt;/script&gt;
&lt;/body&gt;</pre><figcaption>No H1. No internal links. Thin content.</figcaption><p class="split-verdict verdict verdict-bad">Most AI crawlers: nothing to read or quote</p></figure><figure class="split-pane split-real"><p class="split-title">Real browser, what a visitor and Googlebot see</p><div class="split-page" aria-hidden="true"><span class="split-nav"></span><strong>Handmade oak tables</strong><span class="split-line"></span><span class="split-line"></span><span class="split-line short"></span><span class="split-links"></span></div><figcaption>One H1, normal internal links, and the full page content.</figcaption><p class="split-verdict verdict verdict-ok">Google and visitors: fine</p></figure><p class="split-note">So the scanner’s three warnings are false alarms for Google, and the page stays invisible to most AI crawlers until its content is in the raw HTML. The repair queue gets that one real problem.</p></section>`;

const RENDERED_VIEW_HEADS = ["Signal", "Raw HTML (no JavaScript)", "Real browser (rendered)"];

const stackHead = (newLook, index) => (newLook ? ` data-head="${RENDERED_VIEW_HEADS[index]}"` : "");

const renderedVsStaticAuditHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    path: "/rendered-vs-static-seo-audit",
    title: "Rendered vs Static SEO Audit",
    description:
      "AI crawlers like GPTBot read raw HTML and skip JavaScript. Compare the raw HTML with the rendered page to see what they miss, without false alarms.",
    eyebrow: "JavaScript sites and AI crawlers",
    heading: "Rendered vs static: see your page the way a crawler sees it.",
    lead: newLook
      ? "Raw-HTML scanners flag problems on JavaScript sites that aren’t there, and most AI crawlers read that same raw HTML. SEO Fix Kit compares it with the page a real browser shows, and queues a fix only when something is actually wrong."
      : "Scanners that read only raw HTML flag problems on JavaScript sites that are not really there. AI crawlers read that same raw HTML and never run JavaScript. SEO Fix Kit loads the page in a real browser, compares it with the raw HTML, shows what a crawler without JavaScript can see, and only queues a fix when the page a visitor sees is actually wrong.",
    softwareDescription:
      "SEO audit software that loads pages in a real browser and compares them with the raw HTML, to show what crawlers that skip JavaScript can read and to filter out false alarms.",
    body: `
      ${newLook ? SPLIT_VIEW : ""}<section class="grid three" aria-label="Raw HTML scanner compared with a real browser"${newLook ? ' style="display: none;"' : ""}>
        <article class="panel"><strong>Raw HTML scanner</strong><p>No H1. No internal links. Thin content.</p></article>
        <article class="panel proof"><strong>Real browser</strong><p>One H1, normal internal links, and the full page content.</p></article>
        <article class="panel"><strong>Repair queue</strong><p>Nothing to fix for those three. Rerun after the content changes.</p></article>
      </section>
      <section class="band">
        <h2>What each view sees on a JavaScript page</h2>
        <div class="table-scroll" tabindex="0" role="region" aria-label="Raw HTML and rendered page compared">
          <table class="view-compare${newLook ? " stack-table" : ""}">
            <caption>The same JavaScript-built page, read two ways</caption>
            <thead>
              <tr><th scope="col">Signal</th><th scope="col">Raw HTML (no JavaScript)</th><th scope="col">Real browser (rendered)</th></tr>
            </thead>
            <tbody>
              <tr><th scope="row">Main heading (H1)</th><td${stackHead(newLook, 1)}>Missing</td><td${stackHead(newLook, 2)}>Present</td></tr>
              <tr><th scope="row">Internal links</th><td${stackHead(newLook, 1)}>None</td><td${stackHead(newLook, 2)}>Normal navigation links</td></tr>
              <tr><th scope="row">Body text</th><td${stackHead(newLook, 1)}>A loading message</td><td${stackHead(newLook, 2)}>The full page content</td></tr>
              <tr><th scope="row">Structured data added by JavaScript</th><td${stackHead(newLook, 1)}>Not seen</td><td${stackHead(newLook, 2)}>Seen</td></tr>
              <tr><th scope="row">Who reads it this way</th><td${stackHead(newLook, 1)}>GPTBot, ClaudeBot, PerplexityBot, CCBot</td><td${stackHead(newLook, 2)}>Googlebot, visitors</td></tr>
              <tr><th scope="row">Fix queued by SEO Fix Kit</th><td colspan="2">Only when the rendered page is wrong, or when content AI crawlers need is missing from the raw HTML</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="band">
        <h2>The same comparison shows what AI crawlers can read</h2>
        <p>Search Engine Journal reports that the major AI crawlers (GPTBot from OpenAI, ClaudeBot from Anthropic, PerplexityBot and CCBot) fetch raw HTML and do not run JavaScript. If your content only appears after rendering, those crawlers get an empty shell: no headings, no links, no text to quote. The raw-HTML side of the comparison is exactly what they can read.</p>
      </section>
      <section class="band">
        <h2>Why this matters for fixes</h2>
        <p>An agent that trusts a raw-HTML scan can make a site worse. If the scanner says “add an H1” when the rendered page already has one, the fix is a duplicate heading. Comparing both views separates a crawler limitation from a real problem, so the repair queue only gets confirmed problems. It also shows which pages stay invisible to AI crawlers until the content is in the raw HTML.</p>
      </section>
      ${previewFold(
        newLook,
        "How it compares with free static-vs-rendered checkers",
        `<section class="band">
        <h2>Compared with free static-vs-rendered checkers</h2>
        <p>Three free tools already compare raw HTML with the rendered page or test crawlers that skip JavaScript.</p>
        <ul class="check-list">
          <li><a href="https://llmpulse.ai/geo-crawlability-checker" rel="nofollow noopener" target="_blank">LLM Pulse GEO Crawlability Checker</a> fetches the page once as a plain HTTP request and once with JavaScript, then compares headings, body text, links, meta tags and structured data. It is free and emails the report. LLM Pulse has more free GEO tools at <a href="https://llmpulse.ai/free-ai-search-tools" rel="nofollow noopener" target="_blank">llmpulse.ai/free-ai-search-tools</a>.</li>
          <li><a href="https://freeseoaudit.vercel.app/" rel="nofollow noopener" target="_blank">Free SEO Auditor</a> (open source, MIT, <a href="https://github.com/ravigupta0210/seo-auditor" rel="nofollow noopener" target="_blank">ravigupta0210/seo-auditor</a>) runs a no-signup audit with copy-paste fixes, a JavaScript dependency check, cloaking detection across five AI user agents, and an optional Playwright renderer. Site crawls default to 25 pages from sitemap.xml.</li>
          <li><a href="https://github.com/abouchard11/geo-crawl-audit" rel="nofollow noopener" target="_blank">geo-crawl-audit</a> is a Python and curl script with no dependencies. It fetches with a browser user agent, then with about 12 real AI crawler user agents, and reports TTFB, differences between bots, and a raw-HTML class of SSR_FULL / SSR_THIN / CSR_SHELL without running JavaScript. A free single-domain scan is at <a href="https://readablebyai.com" rel="nofollow noopener" target="_blank">readablebyai.com</a>.</li>
        </ul>
        <p>If you only need that one-page comparison, any of them is a fair choice. SEO Fix Kit uses the comparison to filter false alarms, so its persistent repair queue only receives proven findings, and each rerun marks them fixed, still-open, new, or regressed. Audits cover up to 1,000 pages, with a sitemap inventory of up to 50,000 URLs and staged large crawls. No ranking or citation guarantees.</p>
      </section>`
      )}
      <section class="band">
        <h2>See it on a real page</h2>
        <ul class="check-list">
          <li><a href="${origin}/demo">Sample report</a>: shows a raw-HTML false alarm next to the rendered evidence.</li>
          <li><a href="${origin}/check">Free page check</a>: paste any public URL to see the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, nothing stored.</li>
          <li>Reports for verified sites add internal link analysis, page load waterfalls and rerun comparisons.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim a full site audit: the one-page check covers a single public URL. Full site audits need an account. “What AI crawlers can read” here means what a fetcher that does not run JavaScript gets from your raw HTML, based on public reporting about those crawlers. It is not live sampling of ChatGPT, Perplexity or any other answer engine; that is AI visibility tracking, on Pro and Agency Workspace. SEO Fix Kit never guarantees rankings, traffic, indexing, revenue or AI citations.</p>
      </section>${startBand(origin, "Check a page", newLook)}
    `,
    faq: [
      {
        q: "Why does my SEO tool report problems I can’t see in the browser?",
        a: "Most scanners read only the raw HTML and miss content that JavaScript adds. SEO Fix Kit loads the page in a real browser and reports only what the rendered page actually shows."
      },
      {
        q: "Which AI crawlers can’t see content rendered with JavaScript?",
        a: "Search Engine Journal reports that GPTBot, ClaudeBot, PerplexityBot and CCBot fetch raw HTML without running JavaScript. If your content only exists after rendering, they never see it. The raw-HTML side of the comparison shows exactly what they can read."
      },
      {
        q: "Is this the same as checking what ChatGPT or Perplexity say about me?",
        a: "No. SEO Fix Kit never queries AI engines. It measures your own pages: the raw HTML is what a crawler without JavaScript gets, and the rendered page is what a visitor gets."
      },
      {
        q: "Can I see an example before signing up?",
        a: "Yes. The sample report at /demo shows a raw-HTML false alarm next to the rendered evidence, and the free check at /check runs the same comparison on any public URL."
      },
      {
        q: "Why not use a free static-vs-rendered checker like LLM Pulse?",
        a: "Use one if you only need a one-page comparison. LLM Pulse, Free SEO Auditor and geo-crawl-audit do that for free. SEO Fix Kit uses the same comparison to keep false alarms out of a repair queue that tracks approvals and rerun results."
      },
      {
        q: "Does a clean result guarantee rankings?",
        a: "No. A report shows what the crawl could see at the time of the audit. Rankings, traffic, indexing, revenue and AI citations are never guaranteed."
      },
      {
        q: "How does the repair queue use the comparison?",
        a: "Only confirmed problems enter the queue. Each keeps its evidence, a suggested fix, an effort estimate and a check you can rerun after the change ships."
      }
    ]
  });

const AI_READINESS_EXAMPLE = {
  label: "Example result · a product page",
  title: "Can an answer engine use this page?",
  heads: ["What the page has", "Verdict"],
  rows: [
    ["Content depth", "1,284 words after loading", "No problem"],
    ["Schema", "Product, no Organization", "Real problem"],
    ["Canonical and links", "One canonical, 48 links", "No problem"],
    ["Structure", "One heading, clear sections", "No problem"],
    ["Sitemap and llms.txt", "In the sitemap, no llms.txt", "No problem"]
  ],
  note: "Readiness is worked out from the rendered page. llms.txt is optional, so its absence is not a problem. With Search Console connected, problems on pages with more clicks come first."
};

const aiAnswerReadinessHtml = (origin, env = {}, { newLook = false } = {}) => {
  const engines = trackedEnginesText(env);
  return publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    afterHero: newLook ? exampleCardHtml(AI_READINESS_EXAMPLE) : "",
    path: "/ai-answer-readiness",
    title: "AI Answer Readiness Check",
    description:
      "Check whether AI answer engines can read and use your pages: rendered content, schema, links and sitemap. Rank problems by your Search Console traffic.",
    eyebrow: "AI Answer Readiness",
    heading: "Check whether AI engines can use your pages.",
    lead: newLook
      ? `AI answers start with pages an engine can read. SEO Fix Kit checks your rendered pages, schema, links and sitemap, and ranks the problems by the traffic behind them.${engines ? ` Pro and Agency Workspace also track what ${engines} say about you.` : ""}`
      : `AI answers start with pages an engine can read. SEO Fix Kit works out AI Answer Readiness from your rendered pages, schema, links, sitemap and optional llms.txt. Connect Search Console, or import its rows, and the problems are ranked by the traffic behind them.${engines ? ` Pro and Agency Workspace also track what ${engines} say about you.` : " AI visibility tracking, which asks answer engines what they say about you, is switching on soon for Pro and Agency Workspace."}`,
    softwareDescription:
      "SEO audit software with AI Answer Readiness checks built from rendered content, schema, canonical and internal-link clarity, sitemap context, and optional llms.txt reachability. Search Console data ranks the problems by clicks and impressions on the affected pages.",
    body: `
      <section class="band">
        <h2>What the check measures</h2>
        <ul class="check-list">
          <li>Content depth: whether the rendered page has enough real text to quote.</li>
          <li>Schema: Organization, WebSite, SoftwareApplication, WebPage, FAQPage and product markup that names things clearly.</li>
          <li>Canonicals and internal links: one canonical per URL, and links an engine can follow.</li>
          <li>Structure: headings and text that answer the questions people ask.</li>
          <li>Sitemap coverage, plus llms.txt if you have one.</li>
          <li>Traffic ranking: connect Search Console and GA4, or import rank tracker rows, and problems on pages with more clicks and impressions come first.</li>
        </ul>
      </section>
      ${previewFold(
        newLook,
        "How it compares with other AI tools and studies",
        `<section class="band">
        <h2>Compared with CrawlRaven</h2>
        <p>CrawlRaven describes AI search readiness auditors as tools that find the technical reasons you are not cited. It sells a one-time readiness audit that connects Search Console and GA4 so problems are ranked by the traffic behind them. SEO Fix Kit's AI Answer Readiness does the same job: show why a rendered page is hard for an answer engine to use.</p>
        <ul class="check-list">
          <li>Connect Search Console and GA4 on a paid plan, or import rank tracker rows, and SEO Fix Kit ranks readiness problems by the clicks and impressions on the affected pages.</li>
          <li>${engines ? `Pro and Agency Workspace also ask ${engines} real questions about your market and track whether they cite you.` : "AI visibility tracking, which asks answer engines real questions about your market and tracks whether they cite you, is switching on soon for Pro and Agency Workspace."}</li>
          <li>Without traffic data the check still tells you why a page is thin, unclear or missing schema. Traffic data then puts problems on pages with real search demand first.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Compared with free AI visibility checkers</h2>
        <p>These free tools check whether AI engines cite or mention your site. That is AI citation tracking. ${engines ? "SEO Fix Kit's Pro and Agency Workspace plans include it" : "SEO Fix Kit's Pro and Agency Workspace plans will include it once it is switched on"}, next to the readiness check below.</p>
        <ul class="check-list">
          <li><a href="https://definiteseo.com/ai-visibility-checker/" rel="nofollow noopener" target="_blank">DefiniteSEO</a> checks whether ChatGPT and Google AI Overviews cite your site.</li>
          <li><a href="https://revsurgedigital.com/free-tools/geo-audit" rel="nofollow noopener" target="_blank">RevSurge Digital</a> checks whether AI answer engines can read, understand and cite your website.</li>
          <li><a href="https://answervisibilitylab.com/geo-audit-tool" rel="nofollow noopener" target="_blank">Answer Visibility Lab</a> checks brand mentions and citations of your URLs across ChatGPT, Perplexity, Gemini, Claude and Google AI Overviews.</li>
          <li><a href="https://websiteaeogeochecker.com" rel="nofollow noopener" target="_blank">Website AEO GEO Checker</a> shows how ChatGPT, Perplexity, Gemini, Claude AI and Bing AI read your site.</li>
          <li><a href="https://www.veuno.com/ai-visibility-checker/" rel="nofollow noopener" target="_blank">Veuno</a> scores how easily ChatGPT, Claude, Perplexity and Google AI Overviews can find, understand and cite your website.</li>
        </ul>
        <p>If you only need a visibility score, those tools are a fair choice. SEO Fix Kit checks your own pages, and only confirmed problems reach the repair queue, where a rerun confirms each fix.</p>
        <p>No ranking or citation guarantees.</p>
      </section>
      <section class="band">
        <h2>On "technical readiness predicts nothing (r=0.009)"</h2>
        <p>getaisearchscore.com studied 441 domains, Perplexity-only citations, cross-sectional, and found its original 26-check score did not predict citations (r=0.009). It rebuilt its product around content relevance. The result is real, and it fits our limits:</p>
        <ul class="check-list">
          <li>The null result is on one vendor's combined score, not on individual technical faults. A site that blocks AI crawlers is invisible, and a page that only renders with JavaScript is empty to an extractor. getaisearchscore.com itself calls AI crawler access “the only structural factor with an unambiguous effect.”</li>
          <li>The study could not see content that appears only after JavaScript runs. SEO Fix Kit judges readiness on the rendered page, the version an answer engine would parse.</li>
          <li>“Not enough on its own” is different from “predicts nothing.” The vendor's own finding that low-scoring established brands are cited 38.8% of the time points to domain authority, not to technical faults being irrelevant.</li>
        </ul>
        <p>SEO Fix Kit never claims to predict citations. Readiness is a diagnostic, not a citation guarantee. Content relevance is the citation driver; technical health is the hygiene floor that keeps content readable at all. We agree with getaisearchscore.com on both.</p>
      </section>`
      )}
      <section class="grid two" aria-label="Limits of the readiness check">
        <article class="panel"><strong>Readiness is site-proof</strong><p>The readiness check reads your own pages. Asking ${engines || "answer engines"} what they say about you is AI visibility tracking, ${engines ? "on" : "switching on soon for"} Pro and Agency Workspace.</p></article>
        <article class="panel"><strong>No citation guarantee</strong><p>Tracking shows which engines cite you today. It does not promise they will cite you tomorrow.</p></article>
        <article class="panel"><strong>llms.txt stays optional</strong><p>llms.txt is an optional signal. SEO Fix Kit does not claim llms.txt is required for Google Search or AI search.</p></article>
        <article class="panel"><strong>Your pages only</strong><p>Readiness comes from your rendered pages, schema, links, sitemap and optional llms.txt, not from how any engine works inside.</p></article>
      </section>
      <section class="band">
        <h2>How to run the check</h2>
        <ul class="check-list">
          <li>Free: paste a public URL into the <a href="${origin}/check">free page check</a> to see the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, nothing stored.</li>
          <li>Reports for verified sites include AI Answer Readiness next to the rest of the audit. Connect Search Console, or import its rows, to rank the problems by traffic.</li>
          <li>Read the limits on <a href="${origin}/methodology">How it works</a> before relying on any readiness signal.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim to be a readiness report for your site: it describes the check. SEO Fix Kit does not guarantee rankings, traffic, AI citations or revenue.</p>
      </section>${startBand(origin, "Check a page", newLook)}
    `,
    faq: [
      {
        q: "Is this the same as tracking citations in ChatGPT or Perplexity?",
        a: `No. Readiness looks at what your rendered pages, schema, links, sitemap and optional llms.txt let an answer engine understand. Tracking citations${engines ? ` across ${engines}` : ""} is a separate feature, AI visibility, ${engines ? "on" : "switching on soon for"} Pro and Agency Workspace.`
      },
      {
        q: "Does SEO Fix Kit rank AI readiness faults by traffic like CrawlRaven?",
        a: "Yes. Connect Search Console and GA4 on a paid plan, or import rank tracker rows, and problems are ranked by the clicks and impressions on the affected pages."
      },
      {
        q: "Do I need an llms.txt file to pass?",
        a: "No. llms.txt is an optional signal. SEO Fix Kit does not claim llms.txt is required for Google Search or AI search."
      },
      {
        q: "Can I check AI readiness for free?",
        a: "The one-page check at /check loads one public URL in a real browser and shows the evidence and any problems. Full AI Answer Readiness checks are in reports for verified sites."
      },
      {
        q: "Does a good readiness result guarantee AI visibility?",
        a: "No. Readiness is a diagnostic. Rankings, traffic, AI citations and revenue are never guaranteed."
      }
    ]
  });
};

const STORE_COUNT_HEADING = /<h3>([^<]*)<\/h3>|<(?:p|li)><strong>([^<]*)<\/strong>/g;

const storeCountPattern = (stores) => new RegExp(`^(.*?)(?:\\s+—|:)\\s+(\\d+) of ${stores}`);

const storeCounts = (body, stores) => {
  const found = [];
  for (const [, heading, strong] of body.matchAll(STORE_COUNT_HEADING)) {
    const match = (heading ?? strong).trim().match(storeCountPattern(stores));
    if (match) found.push([match[1].trim(), Number(match[2])]);
  }
  return found;
};

const storeChartBody = (body, stores) =>
  body.replace(STORE_COUNT_HEADING, (whole, heading, strong) => {
    const text = heading ?? strong;
    return storeCountPattern(stores).test(text.trim()) ? whole.replace(text, text.trim().replace(" — ", ": ")) : whole;
  });

const storeChartLead = (lead) =>
  lead
    .replace("On 2026-11-12", "On 12 Nov 2026")
    .replace(" and the fix — no store is named,", " and the fix. No store is named,");

const storeChart = (body, stores) => {
  const found = storeCounts(body, stores);
  if (found.length < 4) return "";
  const rows = found
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(
      ([name, count]) =>
        `<li><span class="store-name">${name}</span><span class="store-squares" aria-hidden="true">${Array.from(
          { length: stores },
          (_, index) => `<i class="${index < count ? "on" : ""}"></i>`
        ).join("")}</span><span class="store-count">${count} of ${stores}</span></li>`
    )
    .join("");
  return `<section class="store-chart" aria-label="How many of ${stores} stores had each problem"><p class="check-example-label">${stores} public Shopify stores, audited 12 Nov 2026</p><h2>How many stores had each problem</h2><ol>${rows}</ol><p class="check-example-note">One square per store. Each count, with the evidence and the fix, is further down this page.</p></section>`;
};

function shopifySeoAuditHtml(origin, { newLook = false } = {}) {
  const s = SHOPIFY_AUDIT_SAMPLE;
  const lead =
    `On ${s.auditDate} we audited ${s.completed} public Shopify stores with SEO Fix Kit and counted what the audit found. ` +
    `This page lists the problems that came up most often, each with the evidence the audit recorded and the fix — no store is named, and the free check is one paste away.`;
  const body = `
      <section class="grid three" aria-label="How to start">
        <article class="panel proof"><strong>Free one-page check</strong><p>Paste a product, collection or home page into the <a href="${origin}/check">free page check</a>. You get the rendered evidence, the false alarms ruled out, and real problems with fixes. No account, no email, nothing stored.</p></article>
        <article class="panel"><strong>Audit the whole store</strong><p>Sign in with an emailed link to run audits. Once you verify the site, each audit can cover up to 1,000 pages — every product, collection and content page.</p></article>
        <article class="panel"><strong>Fix Pack when you need it</strong><p>One repair pass on one report, plus one rerun after the fixes ship. You see the price at checkout before you pay.</p></article>
      </section>
      <section class="band">
        <h2>How the sample was built</h2>
        <p>The counts below are not a template. They come from running SEO Fix Kit’s own audit engine on real Shopify stores:</p>
        <ul class="check-list">
          <li><strong>${s.completed} public Shopify stores</strong> (of ${s.attempted} attempted; 3 were excluded before counting — 1 audit failed to complete, 2 changed domain mid-audit so one of the three pages could not be audited).</li>
          <li><strong>${s.pagesPerStore} pages per store</strong> (${s.pagesAudited} pages in total): the home page, one product page and one collection page. Product and collection URLs came from each store’s public products.json or its sitemap.</li>
          <li><strong>Every page was rendered in Chromium</strong> and audited with engine v${s.engineVersion} — the same engine that powers the free one-page check and the site audits. Nothing was logged into; only public pages were read.</li>
          <li><strong>Counts, not names.</strong> No store is named as an example of a problem, and no store’s results are published individually.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What the audit found most often on Shopify</h2>
        <h3>Faceted, filtered and variant URLs are crawlable — 20 of ${s.completed} stores</h3>
        <p>The audit found 211 filter, sort, pagination or variant URLs across the sample sitting in the rendered links of these stores’ pages, such as <code>?variant=…</code> and <code>?color=…</code> addresses next to the plain product URL. Shopify themes produce these links on their own, and most of them only waste crawl.</p>
        <p><strong>Fix:</strong> decide which filtered URLs should be in search. Point the rest at the plain category or product URL with a canonical tag, and block or noindex filter parameters that only waste crawling.</p>
        <h3>Product pages without rendered Product schema — 12 of ${s.completed} stores</h3>
        <p>Of the 25 audited <code>/products/</code> pages, 13 carried a rendered <code>Product</code> JSON-LD object and 12 did not. Twelve of the ${s.completed} stores had at least one audited product page without <code>Product</code> schema. Nine of those twelve emit a <code>ProductGroup</code> object instead, which the engine counts as missing <code>Product</code> schema, and three stores’ audited product pages had no product markup in the rendered DOM at all. Product markup is what makes price, stock and rating details eligible to show in search results.</p>
        <p><strong>Fix:</strong> add Product schema with the name, image, price, stock status and offer details shown on the product page — and check the rendered DOM, not the app settings, to confirm it is actually there.</p>
        <h3>Collection and product pages without BreadcrumbList schema — 15 of ${s.completed} stores</h3>
        <p>Fifteen of the ${s.completed} stores had at least one audited product or collection page (${s.completed * 2} such pages in the sample, one of each per store) with no rendered <code>BreadcrumbList</code>. Breadcrumbs tell search engines where a product sits in the store’s structure, and they are what the breadcrumb trail in a result should be built from.</p>
        <p><strong>Fix:</strong> add visible breadcrumbs (Home &gt; Collection &gt; Product) and BreadcrumbList schema that matches them.</p>
      </section>
      <section class="band">
        <h2>Counts that showed up on nearly every store</h2>
        <p>These are not Shopify-specific — any platform can have them — but they came up store after store:</p>
        <ul class="check-list">
          <li><strong>Basic security headers missing — 26 of ${s.completed}.</strong> The HTML response lacked basic security headers. The engine’s fix is to set the headers at the host or CDN; on Shopify the platform controls response headers, so the practical first step is checking what your theme and apps emit and raising the rest with Shopify support.</li>
          <li><strong>Render-blocking resources and too many third-party requests — 25 of ${s.completed} each.</strong> Themes plus marketing and review apps load CSS and scripts the first view does not need. Fix: remove tags you no longer use, cut duplicate vendors, inline the CSS the first view needs and defer the rest.</li>
          <li><strong>Heading hierarchy needs cleanup — 24 of ${s.completed}</strong>, including 11 stores with more than one H1 on a page and 8 with a page that had no H1 at all. Fix: one H1, then H2 for sections and H3 inside them. Don’t skip a level.</li>
          <li><strong>Social share image incomplete — 21 of ${s.completed}.</strong> At least one audited page was missing og:image or twitter:image, so links to it shared with no picture. Fix: add og:image and twitter:image tags pointing at a 1200x630 image.</li>
          <li><strong>URL redirects before rendering — 20 of ${s.completed}.</strong> Fix: use the final URL in the canonical tag, internal links and sitemap.</li>
          <li><strong>Heavy JavaScript and image payloads — 19 of ${s.completed} each.</strong> Fix: compress large images, serve smaller sizes to phones, split out the code the first view needs and defer the rest.</li>
          <li><strong>Meta descriptions — 19 of ${s.completed}</strong> had a page whose meta description needed tightening, and 10 had a page with no meta description at all. Fix: rewrite it in 1 to 2 sentences that say what the page offers and who it’s for.</li>
          <li><strong>Broken internal links — 15 of ${s.completed}.</strong> Fix: point each link at a page that loads, bring the missing page back, or delete the link.</li>
          <li><strong>Images missing alt attributes — 11 of ${s.completed}.</strong> Fix: describe each meaningful image in a few words; give purely decorative images alt="".</li>
          <li><strong>AI Answer Readiness: helpful structured data not proven — 12 of ${s.completed}.</strong> The rendered pages did not prove the helpful schema an answer engine could use. <a href="${origin}/ai-answer-readiness">How that check works</a>.</li>
        </ul>
      </section>
      <section class="band">
        <h2>What was rare in this sample</h2>
        <p>The counts work both ways. Two Shopify checks barely came up:</p>
        <ul class="check-list">
          <li><strong>Thin collection-page content: 0 of ${s.completed} stores.</strong> The audited collection pages all had more than the engine’s small rendered-text threshold. That may differ on a sample with more small catalogues, but in this sample it was not a problem.</li>
          <li><strong>Out-of-stock product handling: 1 of ${s.completed} stores</strong> (2 pages). Most audited product pages did not trigger the engine’s sold-out handling check.</li>
        </ul>
        <p>If a checklist elsewhere tells you thin collections are the top Shopify problem, this sample did not reproduce that.</p>
      </section>
      <section class="band">
        <h2>What this page does not claim</h2>
        <p>The page does not claim to predict your store: the counts come from ${s.completed} public Shopify stores at one moment (${s.auditDate}), ${s.pagesAudited} pages in total. They are not a prediction for any particular store: a store that audited cleanly on most checks can still fail a check not in this list, and a store with none of these problems still isn’t guaranteed anything. The sample is small, and every store is treated anonymously. The audit reads public pages and files only: it does not log into Shopify admin, does not change themes, apps or settings, and does not guarantee rankings, traffic, indexing or revenue. Results are evidence at the time of the audit.</p>
      </section>${startBand(origin, "Check a Shopify page", newLook)}
    `;
  const chart = newLook ? storeChart(body, s.completed) : "";
  return publicProductPageHtml({
    origin,
    withHeroActions: newLook,
    afterHero: chart,
    path: "/shopify-seo-audit",
    title: "SEO Audit for Shopify Stores",
    description:
      `What an SEO audit finds on real Shopify stores: problem counts from ${s.completed} public stores, ` +
      "each with its evidence and fix. Check one page of your store free.",
    eyebrow: "Shopify SEO audit",
    heading: "An SEO audit built from real Shopify stores.",
    lead: chart ? storeChartLead(lead) : lead,
    softwareDescription:
      "SEO audit software for Shopify stores that loads pages in a real browser, lists confirmed problems with fixes, and reruns the audit to confirm repairs. The Shopify page reports problem counts from a " +
      `${s.completed}-store sample of public Shopify sites.`,
    body: chart ? storeChartBody(body, s.completed) : body,
    faq: [
      {
        q: "How many stores were audited, and how?",
        a: `On ${s.auditDate}, ${s.completed} public Shopify stores (from ${s.attempted} attempted), ${s.pagesPerStore} pages each — home page, one product page, one collection page — ${s.pagesAudited} pages in total. Every page was rendered in a real browser and audited with SEO Fix Kit’s engine v${s.engineVersion}. Only counts are published; no store is named.`
      },
      {
        q: "Why aren’t the stores named?",
        a: "The audit reads public pages, but naming a store as an example of a problem is the owner’s call, not ours. So the page reports counts only."
      },
      {
        q: "Does my store have these problems?",
        a: `Maybe — the counts say what showed up across the sample, not what is on your store. Paste any public product, collection or home page at ${origin}/check to see the same checks run on your page, free, with the evidence.`
      },
      {
        q: "Doesn’t Shopify handle SEO on its own?",
        a: "Shopify covers a lot automatically: redirects for renamed products, canonical tags and sitemaps are generated for you. What the sample still found store after store were the things Shopify leaves to the theme and apps: filter and variant URLs that stay crawlable, product and breadcrumb schema that depends on the theme, third-party app weight, and share images. The audit checks the rendered result, not the settings."
      },
      {
        q: "Do you log into my Shopify admin?",
        a: "No. The audit reads public pages and public files only. It never touches themes, apps, orders or settings, and never makes changes — you approve fixes and your developer ships them."
      },
      {
        q: "Does a clean audit guarantee rankings?",
        a: "No. A report shows what the crawl and the browser could see at the time of the audit. Rankings, traffic, indexing and revenue are never guaranteed."
      }
    ]
  });
}

const ABOUT_PROOF = `
      <section class="about-proof" aria-label="Our first repair"><p class="check-example-label">tinystudio.in · the first site we fixed</p><p class="client-figure"><span>85</span><span class="about-step"> → 99 → </span><span>100</span></p><p>Our first repair was on our founder’s own site: 7 problems to 0 in two fixes, each confirmed by a rerun of the same audit. <a href="/proof">Read the case study</a></p></section>`;

const aboutHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/about",
    title: "About us: who builds it and why",
    description:
      "Why SEO Fix Kit exists, how it works and the limits it keeps: real-browser evidence, only problems that are really there, and a rerun that proves each fix.",
    eyebrow: "About",
    heading: "We built the SEO audit we wanted to trust.",
    lead: "Most audit tools read raw HTML, flag hundreds of warnings and leave you to work out which are real. SEO Fix Kit loads each page in a real browser, reports only what it can prove, and reruns after you ship to show each fix worked.",
    body: `${newLook ? ABOUT_PROOF : ""}
      <section class="grid two" aria-labelledby="how-we-work">
        <h2 class="sr-only" id="how-we-work">How we work</h2>
        <article class="panel"><strong>Evidence over scores</strong><h3>Every problem shows its proof.</h3><p>Each finding comes with what the browser saw on your page, so you can check it yourself before you spend time on it.</p></article>
        <article class="panel"><strong>Fewer, real problems</strong><h3>False alarms are ruled out, in the open.</h3><p>When a simple crawler would flag something the rendered page gets right, the report says so instead of padding the list.</p></article>
        <article class="panel"><strong>Proof after the fix</strong><h3>Done means the rerun passed.</h3><p>A fix counts when a fresh audit of the live page confirms it, not when someone ticks a box. <a href="${origin}/proof">See a real before and after</a>.</p></article>
        <article class="panel"><strong>Honest limits</strong><h3>We say what we don’t do.</h3><p>No ranking guarantees, no traffic estimates, and no claims about AI answers we can’t measure. <a href="${origin}/methodology">Read the full method</a>.</p></article>
      </section>
      <section class="band">
        <h2>The company</h2>
        <ul class="check-list">
          <li>Page checks, site audits of up to 1,000 pages, the Fix Pack, and the Pro and Agency Workspace plans are available now.</li>
          <li>It runs on Cloudflare: pages are rendered with Cloudflare’s browser service and reports are stored in Cloudflare’s data centres.</li>
          <li>Payments are handled by Dodo Payments as merchant of record. We never see your card details.</li>
          <li>Full site audits run only on sites whose owners have verified them. The free page check stores nothing.</li>
        </ul>
      </section>
      <section class="band">
        <h2>Get in touch</h2>
        <p>Questions, feedback or a problem with a report: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. Security reports: see <a href="${origin}/.well-known/security.txt">security.txt</a>. Live service health: <a href="${origin}/status">status page</a>.</p>
      </section>`
  });

function publicProductPageHtml({
  origin,
  path,
  title,
  description,
  eyebrow,
  eyebrowHtml = "",
  heading,
  lead,
  byline = "",
  body,
  faq = [],
  softwareDescription = null,
  extraStyle = "",
  structuredData = [],
  scripts = "",
  breadcrumbs = "",
  headLinks = "",
  mainClass = "",
  withContents = false,
  withHeroActions = false,
  afterHero = "",
  heroAside = "",
  nextSteps = true,
  closing = "band"
}) {
  const extraLd = structuredData.map(ldBlock);
  if (softwareDescription) {
    extraLd.push(ldBlock(serviceLd(origin, softwareDescription)));
  }
  if (faq.length > 0) {
    extraLd.push(
      ldBlock({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faq.map(({ q, a }) => ({
          "@type": "Question",
          name: q,
          acceptedAnswer: { "@type": "Answer", text: a }
        }))
      })
    );
  }
  const hero = `<section class="hero enter${heroAside ? " hero-split" : ""}">${heroAside ? `<div class="hero-copy">` : ""}
        ${breadcrumbs}
        ${eyebrowHtml || `<p class="eyebrow">${escapeHtml(eyebrow)}</p>`}
        <h1>${escapeHtml(heading)}</h1>
        <p class="lead">${escapeHtml(lead)}</p>${
          byline
            ? `
        <p class="byline">${byline}</p>`
            : ""
        }${withHeroActions ? heroActions(origin, pageCta(path)) : ""}${heroAside ? `</div>${heroAside}` : ""}
      </section>${afterHero}`;
  const faqSection =
    faq.length > 0
      ? `
      <section class="band" aria-label="Frequently asked questions">
        <h2>Frequently asked questions</h2>
        <p>Questions people frequently ask, each with a short answer.</p>
        ${faqList(faq)}
      </section>
    `
      : "";
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(brandedTitle(title))}</title>
    <meta name="description" content="${escapeHtml(fitDescription(description))}" />
${pageSocialHead({ origin, title: brandedTitle(title), description: fitDescription(description), path })}${headLinks ? `\n    ${headLinks}` : ""}
${extraLd.join("\n")}
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 1120px; padding: clamp(40px, 6vw, 72px) 22px 72px; min-width: 0; }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 0; max-width: 860px; overflow-wrap: break-word; }
      h2 { font-size: clamp(22px, 3vw, 28px); line-height: 1.2; margin: 0 0 16px; overflow-wrap: break-word; }
      h3 { font-size: 18px; line-height: 1.4; margin: 0 0 8px; }
      p, li { color: var(--ink-soft); font-size: 16px; line-height: 1.65; overflow-wrap: anywhere; }
      p { margin: 0 0 16px; }
      ul { margin: 0; padding-left: 22px; }
      .eyebrow { margin: 0 0 16px; }
      .lead { color: var(--ink-soft); font-size: clamp(18px, 2.2vw, 22px); line-height: 1.55; margin: 24px 0 0; max-width: 760px; }
      .byline { color: var(--ink-muted); font-size: 14px; margin: 16px 0 0; }
      .hero { margin-bottom: 48px; }
      .band { border-top: 1px solid var(--line); padding: 40px 0; }
      .band > p:last-child { margin-bottom: 0; }
      .grid, .package-grid { display: grid; gap: 16px; }
      .grid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      .grid.two, .package-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      section.grid { margin: 0 0 40px; }
      .panel, .package-card { align-content: start; background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); display: grid; gap: 8px; padding: 20px; min-width: 0; }
      .panel p, .package-card p { margin: 0; }
      .package-card { gap: 12px; padding: 24px; }
      .panel.proof, .package-card.live { border-color: var(--line-accent); }
      .panel strong, .package-card span { color: var(--accent); font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
      .package-card h2 { margin: 0; }
      .package-price { border-left: 3px solid var(--gold); color: var(--ink); margin: 2px 0; padding-left: 12px; }
      .package-price strong { color: var(--gold); font-size: 22px; font-weight: 700; }
      .package-card a { align-items: center; border: 1px solid var(--line-accent); border-radius: var(--radius-lg); display: inline-flex; font-size: 14px; justify-content: center; min-height: 40px; padding: 0 14px; width: fit-content; }
      .package-card a:hover { background: var(--accent-surface); border-color: var(--accent); text-decoration: none; }
      .check-list { display: grid; gap: 12px; list-style: none; margin: 0 0 16px; padding-left: 0; }
      .check-list li { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 14px 16px; min-width: 0; }
      .changelog-week h3 { color: var(--ink-soft); font-size: 15px; margin: 28px 0 12px; }
      .changelog-week h2 + h3 { margin-top: 8px; }
      .table-scroll { overflow-x: auto; }
      .view-compare { border-collapse: collapse; min-width: 520px; width: 100%; }
      .view-compare caption { color: var(--ink-muted); font-size: 14px; padding-bottom: 10px; text-align: left; }
      .view-compare th, .view-compare td { border-bottom: 1px solid var(--line); font-size: 15px; padding: 12px; text-align: left; vertical-align: top; }
      .view-compare thead th { color: var(--ink); font-size: 14px; }
      .view-compare tbody th { color: var(--ink); font-weight: 600; }
      @media (max-width: 760px) { .grid.three, .grid.two, .package-grid { grid-template-columns: 1fr; } main { padding-top: 32px; } }${extraStyle}
    </style>
  </head>
  <body>
    ${siteHeader(origin, path)}
    <main class="hero-light${mainClass ? ` ${mainClass}` : ""}" id="main">
      ${
        withContents
          ? contentsLayout(body, hero)
          : `${hero}
      ${body}`
      }
      ${faqSection}
      ${nextSteps ? nextStepLinks(origin, path) : ""}
      ${pageEnd(origin, closingCta(path, body), closing)}
    </main>
    ${siteFooter(origin)}${scripts}
  </body>
</html>`;
}

const PROOF_CASE = {
  site: "tinystudio.in",
  siteLabel: "Tiny Studio portfolio",
  caseDate: "2026-06-20",
  owner: "Founder-owned (consented and redacted)",
  before: {
    score: 85,
    findings: 7
  },
  intermediate: {
    score: 99,
    findings: 2
  },
  after: {
    score: 100,
    findings: 0
  },
  changes: [
    {
      label: "PR #4",
      summary:
        "Tracked static Pages bundle, removed Google Fonts from render path, non-blocking preload for styles, apple-touch-icon, /llms.txt, support ContactPage JSON-LD, /support heading hierarchy, mailto links in place of Cloudflare email-obfuscation, social preview images, expanded Promptly privacy copy."
    },
    {
      label: "PR #5",
      summary: "Strict-Transport-Security header via public/_headers."
    }
  ]
};

const SPEED_LABELS = {
  lcp: "Largest Contentful Paint",
  inp: "Interaction to Next Paint",
  cls: "Cumulative Layout Shift"
};

const ownSpeedSection = (speed) =>
  speed?.ready
    ? `
      <section class="receipt" aria-label="Our own page speed">
        <h2>Our own speed, measured on real visits</h2>
        <dl>
${Object.entries(SPEED_LABELS)
  .map(
    ([metric, label]) =>
      `          <dt>${label}</dt><dd>${formatSpeedValue(metric, speed[metric].p75)}${speed[metric].rating ? ` (${speed[metric].rating.replace("-", " ")})` : ""}</dd>`
  )
  .join("\n")}
          <dt>Measured</dt><dd>75th percentile of real visits to seofixkit.com over the last ${RUM_WINDOW_DAYS} days, by the same speed script customers add to their sites.</dd>
        </dl>
      </section>`
    : "";

const problemsText = (count) => `${count} ${count === 1 ? "problem" : "problems"}`;
const historyFact = (row) => `${row.score}/100, ${problemsText(row.findings)} (${row.day})`;
const historyDay = (day) =>
  `<time datetime="${day}">${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`))}</time>`;
const historyFactHtml = (row) => `${row.score}/100, ${problemsText(row.findings)}, ${historyDay(row.day)}`;

/** @param {object|null} history from ownScoreHistory: first, latest, lowest and weekly rows of our own daily audits
 * @param {string} origin site origin
 * @param {boolean} newLook new-look page, which folds the weekly table away
 * @returns {string} the "our own site" section, or "" with no history so the page never shows an empty block */
const ownHistorySection = (history, origin, newLook) => {
  if (!history?.count) return "";
  const host = escapeHtml(history.host);
  const table = `<table class="history-table">
            <caption>The last audit recorded in each week. Weeks start on Monday.</caption>
            <thead><tr><th scope="col">Week of</th><th scope="col">Score</th><th scope="col">Problems</th></tr></thead>
            <tbody>
${history.weeks.map((row) => `              <tr><th scope="row">${historyDay(row.week)}</th><td>${row.score}/100</td><td>${row.findings}</td></tr>`).join("\n")}
            </tbody>
          </table>`;
  return `
      <section class="receipt own-history" ${newLook ? `aria-labelledby="own-history-title"` : `aria-label="Our own site, audited every day"`}>
        <h2${newLook ? ` id="own-history-title"` : ""}>Our own site, audited every day</h2>
        <p>Every day SEO Fix Kit runs its own automated audit of <code>https://${host}/</code>, the same audit customers run, from our own account. These are the scores it recorded over the last ${history.windowDays} days, one per day (the last audit of each day). They are audit scores only: no traffic or ranking claim is made. Read <a href="${origin}/methodology">how the audit works</a>.</p>
        <dl>
          <dt>First recorded</dt><dd>${historyFactHtml(history.first)}</dd>
          <dt>Latest</dt><dd>${historyFactHtml(history.latest)}</dd>
          <dt>Lowest</dt><dd>${historyFactHtml(history.lowest)}</dd>
          <dt>Days recorded</dt><dd>${history.count}</dd>
        </dl>
        ${newLook ? `<details class="fold"><summary>Score by week</summary>${table}</details>` : table}
      </section>`;
};

/** @param {object|null} history from ownScoreHistory
 * @param {string} origin site origin
 * @returns {string} the same facts as ownHistorySection, as Markdown, or "" with no history */
const ownHistoryMarkdown = (history, origin) =>
  history?.count
    ? `## Our own site, audited every day

Every day SEO Fix Kit runs its own automated audit of https://${history.host}/, the same audit customers run, from our own account. These are the scores it recorded over the last ${history.windowDays} days, one per day (the last audit of each day). They are audit scores only: no traffic or ranking claim is made. How the audit works: ${origin}/methodology

- First recorded: ${historyFact(history.first)}
- Latest: ${historyFact(history.latest)}
- Lowest: ${historyFact(history.lowest)}
- Days recorded: ${history.count}

| Week of | Score | Problems |
| --- | --- | --- |
${history.weeks.map((row) => `| ${row.week} | ${row.score} | ${row.findings} |`).join("\n")}

`
    : "";

const PROOF_STEP_CHANGES = [
  `The first audit found ${PROOF_CASE.before.findings} problems.`,
  "Fix 1: faster fonts and styles, clearer headings, and contact details search engines can read.",
  "Fix 2: a security header that tells browsers to always use the secure address."
];

const stepChange = (newLook, index) => (newLook ? `<p class="step-change">${PROOF_STEP_CHANGES[index]}</p>` : "");

const proofReceipt = () => `      <section class="receipt" aria-label="Case details">
        <h2>Details</h2>
        <dl>
          <dt>Site</dt><dd>${escapeHtml(PROOF_CASE.siteLabel)} (${escapeHtml(PROOF_CASE.site)})</dd>
          <dt>Owner</dt><dd>${escapeHtml(PROOF_CASE.owner)}</dd>
          <dt>Case date</dt><dd>${PROOF_CASE.caseDate}</dd>
          <dt>Audit</dt><dd>SEO Fix Kit production audit of <code>https://${PROOF_CASE.site}/</code></dd>
          <dt>Reruns</dt><dd>After fix 1: ${PROOF_CASE.intermediate.score}/100, ${PROOF_CASE.intermediate.findings} problems. After fix 2: ${PROOF_CASE.after.score}/100, ${PROOF_CASE.after.findings} problems.</dd>
          <dt>Approval</dt><dd>Owner-approved implementation pack; merged PRs ${PROOF_CASE.changes.map((change) => change.label).join(" and ")}</dd>
          <dt>Result</dt><dd>${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.findings}; score ${PROOF_CASE.before.score} &rarr; ${PROOF_CASE.after.score}/100</dd>
        </dl>
      </section>
`;

const proofChanges = (hidden) => `      <section>
        <h2${hidden ? " hidden" : ""}>What changed</h2>
        <ul>
${PROOF_CASE.changes.map((change) => `          <li><strong>${escapeHtml(change.label)}</strong>: ${escapeHtml(change.summary)}</li>`).join("\n")}
        </ul>
      </section>
`;

const proofBoundary = (hidden) => `      <section class="boundary">
        <h2${hidden ? " hidden" : ""}>What this case study does not claim</h2>
        <p>The case study does not claim more than one site, one audit and one set of fixes can show.</p>
        <ul>
          <li>No ranking, traffic, indexing, citation, or revenue promise is made for ${escapeHtml(PROOF_CASE.site)} or any other site.</li>
          <li>SEO Fix Kit did not publish CMS changes, open GitHub pull requests, merge code, or call provider admin APIs. The owner applied and merged both PRs.</li>
          <li>Published with the founder’s consent, with internal details removed. It is not a paid Fix Pack delivery.</li>
          <li>Another site will start from different numbers and end at different ones. This result applies to this site only.</li>
        </ul>
      </section>
`;

const proofDetails = (newLook) =>
  newLook
    ? `<details class="fold"><summary>What each fix changed, in technical terms</summary>${proofChanges(true).trim()}</details><details class="fold"><summary>Case details</summary>${proofReceipt().trim()}</details><details class="fold"><summary>What this case study does not claim</summary>${proofBoundary(true).trim()}</details>`
    : `${proofReceipt()}${proofChanges(false)}${proofBoundary(false)}`;

function proofCaseHtml(origin, speed = null, quotes = [], { newLook = false } = {}, history = null) {
  const description = `Case study: a portfolio site went from ${PROOF_CASE.before.score}/100 with ${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.score}/100 with ${PROOF_CASE.after.findings} after two owner-approved fixes, measured by the same audit each time.`;
  const title = "Case Study: 85 to 100 in Two Fixes - SEO Fix Kit";
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
${pageSocialHead({ origin, title, description, path: "/proof" })}
${ldBlock(
  serviceLd(
    origin,
    "SEO audits in a real browser with a repair queue, implementation notes and reruns that confirm each fix. It changes your site only after you approve each fix, and makes no ranking promise."
  )
)}
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 1120px; padding: clamp(40px, 6vw, 72px) 22px 64px; min-width: 0; }
      .enter > p { max-width: 720px; }
      .panel p, .panel li { font-size: 16px; }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 0 0 20px; max-width: 820px; overflow-wrap: break-word; }
      h2 { font-size: clamp(22px, 3vw, 28px); line-height: 1.2; margin: 0 0 12px; overflow-wrap: break-word; }
      p, li { color: var(--ink-soft); font-size: 17px; line-height: 1.62; overflow-wrap: anywhere; word-break: break-word; }
      ul { padding-left: 22px; }
      section { margin: 0 0 32px; }
      .grid { display: grid; gap: 16px; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 32px 0; }
      .panel { display: grid; gap: 4px; min-width: 0; }
      .panel p { margin: 0; }
      .panel strong { color: var(--gold); display: block; font-size: 12px; font-weight: 600; letter-spacing: .08em; margin-bottom: 4px; text-transform: uppercase; }
      .panel.score p strong { color: var(--ink); display: inline; font-size: clamp(36px, 4vw, 48px); font-weight: 700; letter-spacing: -0.04em; margin: 0; text-transform: none; }
      .panel.before { border-color: var(--gold-line); }
      .panel.intermediate { border-color: var(--line-strong); }
      .panel.after { border-color: var(--line-accent); }${QUOTES_STYLE}
      .plan-note { color: var(--ink-muted); font-size: 14px; margin: 16px 0 0; }
      .panel.after > strong { color: var(--accent); }
      .panel.score { gap: 10px; padding: 24px; }
      .panel.score::after { background: linear-gradient(90deg, var(--accent) calc(var(--score) * 1%), var(--surface-strong) 0); border-radius: 999px; content: ""; height: 6px; order: 2; }
      .panel.before.score::after { background: linear-gradient(90deg, var(--gold) calc(var(--score) * 1%), var(--surface-strong) 0); }
      .panel.score p:last-child { order: 3; }
      .receipt { background: var(--surface-sunken); border: 1px solid var(--line-accent); border-radius: var(--radius-lg); padding: 20px 22px; margin: 24px 0; min-width: 0; }
      .receipt h2 { color: var(--accent); font-size: 12px; font-weight: 600; letter-spacing: .08em; margin: 0 0 12px; text-transform: uppercase; }
      .receipt dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; }
      .receipt dt { color: var(--ink-muted); font-weight: 500; }
      .receipt dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
      .history-table { border-collapse: collapse; margin: 16px 0 0; max-width: 560px; width: 100%; }
      .history-table caption { color: var(--ink-muted); font-size: 14px; margin-bottom: 8px; text-align: left; }
      .history-table th, .history-table td { border-bottom: 1px solid var(--line); font-size: 15px; padding: 8px 12px; text-align: left; }
      .history-table thead th { color: var(--ink); font-weight: 600; }
      .history-table tbody th, .history-table td { color: var(--ink-soft); font-weight: 500; }
      .history-table :is(td, thead th:not(:first-child)) { font-variant-numeric: tabular-nums; text-align: right; }
      .boundary { background: var(--gold-surface); border: 1px solid var(--gold-line); border-radius: var(--radius-lg); padding: 20px 22px; margin: 24px 0; }
      @media (max-width: 760px) { .grid { grid-template-columns: 1fr; } .receipt dl { grid-template-columns: 1fr; gap: 2px 0; } .receipt dd { margin-bottom: 8px; } main { padding-top: 32px; } }
    </style>
  </head>
  <body>
    ${siteHeader(origin, "/proof")}
    <main class="hero-light" id="main">
      <section class="enter">
        <p class="kicker">Case study</p>
        <h1>85 to 100 in two fixes.</h1>
        <p>The first repair done with SEO Fix Kit was on our founder’s own portfolio site, Tiny Studio, published here with consent. The owner shipped two changes using an SEO Fix Kit implementation pack, and the same audit ran on the same host before and after each one.</p>
        <p><a class="cta" href="${origin}/proof.md">Download as Markdown</a></p>${newLook ? heroActions(origin) : ""}
      </section>
      <section class="grid${newLook ? " score-steps" : ""}" aria-label="Audit scores before and after each fix">
        <article class="panel before score" style="--score: ${PROOF_CASE.before.score}">
          <strong>Before</strong>
          <p>Score <strong>${PROOF_CASE.before.score}</strong>/100 &middot; ${PROOF_CASE.before.findings} problems</p>
        ${stepChange(newLook, 0)}</article>
        <article class="panel intermediate score" style="--score: ${PROOF_CASE.intermediate.score}">
          <strong>After fix 1</strong>
          <p>Score <strong>${PROOF_CASE.intermediate.score}</strong>/100 &middot; ${PROOF_CASE.intermediate.findings} problems</p>
        ${stepChange(newLook, 1)}</article>
        <article class="panel after score" style="--score: ${PROOF_CASE.after.score}">
          <strong>After fix 2</strong>
          <p>Score <strong>${PROOF_CASE.after.score}</strong>/100 &middot; ${PROOF_CASE.after.findings} problems</p>
        ${stepChange(newLook, 2)}</article>
      </section>
${newLook ? "" : proofDetails(false)}${ownSpeedSection(speed)}${ownHistorySection(history, origin, newLook)}${customerQuotesHtml(quotes)}
      <section>
        <h2>How to read this page</h2>
        <p>The same audit ran three times on the same host: before the repair, after the first merge and after the second. The scores, problem counts and the changes in each pull request are all here, so anyone can audit <code>https://${PROOF_CASE.site}/</code> again and compare. This is not a prediction of your results. It shows real problems, the fixes that closed them, and the reruns that confirmed it.</p>
        <p><a href="${origin}/check">Check a page on your site</a>, read <a href="${origin}/methodology">how the audit works</a>, or see <a href="${origin}/pricing">pricing</a>.</p>
      </section>
      ${newLook ? proofDetails(true) : ""}${siteCtaBand(origin)}
    </main>
    ${siteFooter(origin)}
  </body>
</html>`;
}

const proofCaseMarkdown = (
  origin,
  history = null
) => `# SEO Fix Kit case study: 85 to 100 in two fixes (${PROOF_CASE.caseDate})

Our founder’s ${PROOF_CASE.siteLabel} (${PROOF_CASE.site}) went from ${PROOF_CASE.before.score}/100 with ${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.score}/100 with ${PROOF_CASE.after.findings} problems after two owner-approved changes. Published with consent, with internal details removed.

## Details

- Site: ${PROOF_CASE.siteLabel} (${PROOF_CASE.site})
- Owner: ${PROOF_CASE.owner}
- Case date: ${PROOF_CASE.caseDate}
- Audit: SEO Fix Kit production audit of https://${PROOF_CASE.site}/
- Reruns: after fix 1, ${PROOF_CASE.intermediate.score}/100 with ${PROOF_CASE.intermediate.findings} problems; after fix 2, ${PROOF_CASE.after.score}/100 with ${PROOF_CASE.after.findings} problems
- Approval: Owner-approved implementation pack; merged PRs ${PROOF_CASE.changes.map((change) => change.label).join(" and ")}
- Result: ${PROOF_CASE.before.findings} problems to ${PROOF_CASE.after.findings}; score ${PROOF_CASE.before.score} -> ${PROOF_CASE.after.score}/100

## Scores

| Stage | Score | Problems |
| --- | --- | --- |
| Before | ${PROOF_CASE.before.score} | ${PROOF_CASE.before.findings} |
| After fix 1 | ${PROOF_CASE.intermediate.score} | ${PROOF_CASE.intermediate.findings} |
| After fix 2 | ${PROOF_CASE.after.score} | ${PROOF_CASE.after.findings} |

## What changed

${PROOF_CASE.changes.map((change) => `- ${change.label}: ${change.summary}`).join("\n")}

## What this case study does not claim

- No ranking, traffic, indexing, citation, or revenue promise is made for ${PROOF_CASE.site} or any other site.
- SEO Fix Kit did not publish CMS changes, open GitHub pull requests, merge code, or call provider admin APIs. The owner applied and merged both PRs.
- Published with the founder’s consent, with internal details removed. It is not a paid Fix Pack delivery.
- Another site will start from different numbers and end at different ones. This result applies to this site only.

${ownHistoryMarkdown(history, origin)}## How to read this page

The same audit ran three times on the same host: before the repair, after the first merge and after the second. The scores, problem counts and the changes in each pull request are all here, so anyone can audit https://${PROOF_CASE.site}/ again and compare. This is not a prediction of your results. It shows real problems, the fixes that closed them, and the reruns that confirmed it.

- Anonymous one-page check: ${origin}/check
- How the audit works: ${origin}/methodology
- Pricing: ${origin}/pricing
`;

const PRIVACY_DATA_ITEMS = [
  [
    "What we store",
    `<li>We store your email address, signup source, UTM fields, landing path, referrer, browser user agent, country code when Cloudflare provides it, signup timestamps, and short-lived access-link records.</li>`
  ],
  [
    null,
    `<li>Private audits store the website URL, rendered-page audit findings, screenshots or extracted page facts when available, report owner, session reference, target host, and report expiry timestamp.</li>`
  ],
  [
    null,
    `<li>Fix Pack records store checkout status, Dodo payment identifiers, payment amount and currency, fulfillment notes, final rerun report links, delivery notifications, and admin audit events. We never see or store your card details; Dodo Payments processes payment as merchant of record under its own privacy policy.</li>`
  ],
  [
    null,
    `<li>Audit widgets and score badges: when you check a site through an audit widget on someone else's website, we store the email and site address you enter, the score and problem count, and pass them to that widget's owner, who decides how to contact you. Public score badges and score pages show only a site's score, problem count and trend, never the problems themselves. Widget leads are deleted after 12 months.</li>`
  ],
  [
    "Cookies and browser storage",
    `<li>Cookies and local browser storage: we set only essential, HttpOnly session cookies (sign-in, admin login, and report-unlock state), and the dashboard may keep your access email and dashboard state in sessionStorage on your device. For the length of a browser tab, sessionStorage also keeps the campaign tag (utm or ref) and the site that linked you here; if you sign in, we save that with your email so we know which channels bring customers. No advertising, analytics, or cross-site tracking cookies are set. We measure how fast our own pages load with the same cookieless speed script our customers use: it sends the page path, phone or desktop, the referring site and timing numbers, with no cookies or identifiers.</li>`
  ],
  [
    "Processors and AI",
    `<li>Processors we use to run the service: Cloudflare (hosting, database, file storage, email delivery and browser rendering; data may be processed anywhere on Cloudflare's network) and Dodo Payments (checkout and payment webhooks as merchant of record). When you install from the Shopify App Store, Shopify bills you instead of Dodo. If you sign in with Google or Microsoft (including company single sign-on), we ask only for your email address and a verified sign-in token (<code>openid email</code>) and receive nothing else from your account. When the service hits an error, the request method, path (without its query string) and error message are written to Cloudflare's Workers logs and kept in our database for 7 days, so we can find and fix faults.</li>`
  ],
  [
    null,
    `<li>AI assistants you connect: when you connect Claude, ChatGPT or another MCP client, signing in creates an API key for that assistant, which you can revoke under Developer API. We receive only the tool requests it sends (like a site address or an audit ID), never your conversation, and send the results back to that assistant only. That includes Search Console results when you ask for them, which then fall under that assistant's own privacy terms.</li>`
  ],
  [
    null,
    `<li>AI answer checks: on Pro and Agency Workspace, AI visibility sends the questions you track, plus your brand, site and competitor names, to ${AI_ANSWER_PROVIDER_NAMES}, and stores the answers they return. ChatGPT and Gemini questions can be asked in their public apps through DataForSEO, the way a signed-out visitor would ask, and Google AI Mode questions go through DataForSEO too. When we hold no Perplexity key, Perplexity questions go to its API through DataForSEO. Those apps follow their own consumer terms, which can let the provider use questions to improve its models. The other providers get questions through their APIs, whose terms say they do not train models on API traffic. Either way we send only the questions and those names, never personal data or email addresses. A Search Console query reaches them only if you add it as a question or run the AI follow-up search check on a report, as the <a href="#google-user-data">Google user data</a> section explains.</li>`
  ],
  [
    null,
    `<li>AI drafts you ask for: when you ask for ${AI_DRAFT_USES}, we send the text that draft needs to Anthropic (Claude) through its API and keep only the draft it returns. That text can hold personal data you give us: a review's text (we leave out the reviewer's name), or the contact name you enter for an outreach email. We send nothing to Anthropic for a draft you don't ask for or turn on. Its API terms say it does not train models on API traffic.</li>`
  ],
  [
    "Data we read and accounts you connect",
    `<li>Public data we read: audits fetch the pages you ask us to check, Google PageSpeed Insights for speed data, public DNS records over Cloudflare DNS, Common Crawl's public web graph for backlinks, Wikidata to see whether your site has an entity record, and Tranco's public top-sites list and Cloudflare Radar's domain rankings, which receive only a domain name, to estimate a site's traffic. On paid plans, we send your home page address to Google Web Risk to check whether Google lists the site as unsafe. Search results, keyword volumes and keyword research come from DataForSEO, Serper and Litescrape, and from our own Google Ads and Microsoft Advertising accounts, which receive the keywords and locations each lookup needs. The <a href="#google-user-data">Google user data</a> section says which of your Search Console queries go to them. To show a competitor's ads, we look up its domain or brand name in Google's Ads Transparency Center (through DataForSEO) and in the Meta and TikTok ad libraries (through ScrapeCreators), and to see ads in ChatGPT answers we send your tracked keywords to ChatGPT through DataForSEO. None of these lookups carry personal data.</li>`
  ],
  [
    null,
    `<li>Accounts you connect: you choose each one, and nothing is connected by default.
          <ul>
            <li>Google: Search Console and Google Analytics (read-only), and if you add them, Google Business Profile, Merchant Center, Google Ads, the Indexing API and YouTube. You can also allow sitemap submission, which uses Search Console's write scope. The <a href="#google-user-data">Google user data</a> section below lists every scope.</li>
            <li>Bing Webmaster Tools (reading search data and submitting sitemaps you ask us to) and Microsoft Advertising (we read the last 30 days of campaign, search term and keyword performance, and make only the changes you approve, such as negative keywords, paused keywords, budget changes or new ads added paused; never sent to AI providers).</li>
            <li>OpenAI Ads, with the API key you paste (we read the last 30 days of ChatGPT ad campaigns, spend, impressions and clicks, and only pause campaigns you approve; never sent to AI providers).</li>
            <li>Gmail or Outlook, for link outreach: we send only the emails you approve, from your own mailbox. To mark a prospect as replied, we read the headers of those threads (Gmail metadata, or Outlook mail access); we don't read or store other email.</li>
            <li>Site and store platforms, to apply fixes you approve: GitHub, GitLab, Shopify, WordPress, Webflow, Wix, BigCommerce, Magento, Ghost, Contentful, Sanity, Storyblok and Strapi.</li>
            <li>Issue trackers and CRMs, to create tasks you send them: GitHub Issues, GitLab, Linear, Jira, Asana, ClickUp, Trello, monday.com, Notion and HubSpot. We send the issue title, the affected pages and the fix steps.</li>
            <li>Analytics and call tracking, read-only: Plausible, Matomo, Fathom and CallRail. We read visit, conversion and call counts by page and source; we don't receive callers' phone numbers or recordings.</li>
            <li>Microsoft Clarity, read-only: with the Data Export token you paste, we read once a day the 24-hour totals Clarity reports per page and per channel and source: sessions, page views, scroll depth, active time, and how many sessions had rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling. We don't receive recordings, heatmaps, IP addresses or anything about a single visitor.</li>
            <li>Post stack publishing, only when you press Publish: a GitHub token limited to gists, a Google Doc you allow us to create, or LinkedIn sign-in (OpenID and posting as you). We publish only the draft you approve, in your name, and record its link.</li>
            <li>Google BigQuery: with a service-account key you give us, we write your report data into tables in your own project. We don't read anything else there.</li>
            <li>Slack, for alerts you set up, and Vercel or Netlify deploy notifications, which start an audit when your site deploys. For deploy hooks we keep only the signing secret, not an access token.</li>
          </ul>
          We keep each access token or key encrypted (AES-GCM), use it only for the site you connected, and delete it when you disconnect or delete your account. Disconnecting Google also revokes our access at Google.</li>`
  ]
];

const privacyDataList = (newLook) => {
  if (!newLook)
    return `<ul>
        ${PRIVACY_DATA_ITEMS.map(([, item]) => item).join("\n        ")}
      </ul>`;
  const groups = [];
  for (const [heading, item] of PRIVACY_DATA_ITEMS) {
    if (heading || !groups.length) groups.push({ heading: heading || "", items: [] });
    groups.at(-1).items.push(item);
  }
  return groups
    .map(
      (group) => `<h2 class="legal-subhead">${group.heading}</h2>
      <ul>
        ${group.items.join("\n        ")}
      </ul>`
    )
    .join("\n      ");
};

const privacyHtml = (origin, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? {} : null,
    origin,
    title: "Privacy policy: what we collect and why",
    path: "/privacy",
    description: "What SEO Fix Kit collects, why, who processes it, how long we keep it, and how to have it deleted.",
    body: `<p>SEO Fix Kit ("we") collects only what we need to sign you in, run your audits, take payment, and send you repair updates. We are the data controller for this information. Contact us at <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>
      ${privacyDataList(newLook)}
      <h2 id="google-user-data">Google user data</h2>
      <p>When you connect Google, we ask for read-only access to Search Console (<code>webmasters.readonly</code>) and Google Analytics (<code>analytics.readonly</code>), plus your email address to match the connection to your account. If you choose to add them, we also read your Google Business Profile, Merchant Center and Google Ads accounts; Google only offers edit-level permissions for these (<code>business.manage</code>, <code>content</code>, <code>adwords</code>), and we only read them, except that you can approve specific Google Ads changes (adding negative keywords, pausing keywords, changing a budget or adding a paused ad) for us to make. Other optional scopes, each asked for only when you turn on the feature that needs it:</p>
      <ul>
        <li>Sitemap submission (<code>webmasters</code>): Search Console's full scope, which Google requires for submitting sitemaps. We use it only to submit or resubmit the sitemaps you choose; everything else stays read-only.</li>
        <li>Indexing API (<code>indexing</code>): we notify Google of new or removed job posting and livestream pages you pick, as Google allows only for those page types.</li>
        <li>YouTube (<code>youtube.readonly</code>, <code>yt-analytics.readonly</code>): we read your channel's videos and their views, so we can check video SEO and match videos to your pages.</li>
        <li>Google Docs (<code>drive.file</code>): only when you publish a post stack draft as a Google Doc. We create that one document in your Drive, share it with anyone with the link and publish it to the web. We can't see or open any other file in your Drive.</li>
        <li>Gmail (<code>gmail.send</code>, and <code>gmail.metadata</code> where enabled): used only for the outreach emails you approve, as described above.</li>
        <li>BigQuery (<code>bigquery</code>): used through your own service-account key, only to write report data to your project.</li>
      </ul>
      <p>We use Google data only to show your clicks, queries, indexing status, pages, organic traffic and ad performance inside your own reports, rank the problems we find by the traffic they affect, track changes over time, check rankings and search volumes for your queries, and write the ${AI_GOOGLE_DATA_USE_LIST.slice(0, -1).join(", ")} and ${AI_GOOGLE_DATA_USE_LIST.at(-1)} you turn on or ask for. We never sell it, use it for advertising, let people read it except with your consent, for security, to comply with law, or when it is aggregated and anonymized for internal operations, and we never use it to train AI or machine-learning models. ${GOOGLE_DATA_VENDOR_SENTENCE} ${AI_GOOGLE_DATA_SENTENCE} ${AI_VISIBILITY_GOOGLE_DATA_SENTENCE} It also reaches an AI assistant you connect to SEO Fix Kit when you ask that assistant for your Search Console data or ask it a question about your report.</p>
      <p>Only if you turn on Share search terms anonymously in your account, your sites' Search Console queries, with their impressions and clicks, are added to a shared keyword library other customers can search. We store them without your site or email (each is kept only as a one-way hash), leave out branded queries and queries with an email, link or long number, and show a query only once 3 different sites report it. Turning the setting off or deleting your account removes everything you shared, and shared queries expire after 90 days.</p>
      <p>SEO Fix Kit's use and transfer of information received from Google APIs to any other app will adhere to the <a href="https://developers.google.com/terms/api-services-user-data-policy" rel="noopener">Google API Services User Data Policy</a>, including the Limited Use requirements. Google data is kept with your reports and your keyword history so you can see change over time, and all of it is deleted when you delete your account. You can revoke access any time from your account or at <a href="https://myaccount.google.com/permissions" rel="noopener">myaccount.google.com/permissions</a>.</p>
      <h2 id="your-data">Retention, deletion and access</h2>
      <ul>
        <li>Retention: reports expire after 30 days. On Pro and Agency Workspace they are kept for 12 months, and for 30 days after the plan ends. Reports tied to a paid Fix Pack stay available while we operate the service. To show your progress over time, we keep each report’s page address, score, problem count and date for 12 months. Admin logs, payment records, and notification logs are kept for operating, support, abuse prevention, and payment reconciliation. Rate-limit counters expire automatically.</li>
        <li>We do not sell your personal data and do not send unrelated promotions.</li>
        <li>Deletion: delete your account yourself under Billing in your account (sign in with an email link first, even if you only joined the waitlist). It takes effect right away and removes your reports and stored report files, sites, checks, alerts, API keys, team, widget and badge data, settings, sign-in records and waitlist signup, and your email from other accounts' teams and repair boards. We keep only the payment records accounting and tax rules require (amounts, dates, payment, refund and dispute IDs), with your email, site and notes removed; Dodo Payments keeps its own records as merchant of record. If a Fix Pack is paid but not delivered, or a refund, dispute or subscription is still open, deletion waits until it settles. Deletion requests sent to <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> run through the same process once we confirm the address is yours.</li>
        <li>Access: download a copy of your data any time with Download my data under Billing in your account, or email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> (or reply to any email we send). We answer verified requests within 30 days.</li>
        <li>Correction: you can change your email and site details in your account, or ask us to correct anything else we hold.</li>
      </ul>
      <h2 id="no-account">If you don't have an account</h2>
      <p>We may hold a little data about people who never signed up: an email on the waitlist, a message sent through the support chat, an address entered in someone's audit widget, or a visit to a shared report. To get a copy of it, correct it or delete it, email <a href="mailto:support@seofixkit.com?subject=Data%20request">support@seofixkit.com</a> from that address with the subject "Data request" and say what you want. We confirm the address is yours by replying to it, then answer within 30 days and send a copy as a file you can read. We never ask for more data than we need to find yours.</p>
      <h2>Your rights where you live</h2>
      <ul>
        <li>EU, UK and similar laws: you can ask for access, correction, deletion, a portable copy, or a restriction of processing, and object to processing based on our legitimate interests. You can also complain to your local data protection authority.</li>
        <li>India (Digital Personal Data Protection Act, 2023): you can ask for a summary of the personal data we hold and how we use it, have it corrected, completed, updated or erased, withdraw consent at any time (as easily as you gave it), and nominate someone to act for you if you die or become unable to. Send these requests and any grievance to <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>. If we don't resolve a grievance, you can complain to the Data Protection Board of India.</li>
      </ul>
      <p>Last updated: December 8, 2026.</p>`
  });

const SUPPORT_LINKS = [
  ["Billing", "Change plan, card or invoices", "/docs/billing"],
  ["Refunds", "What can be refunded, and how", "/docs/refunds"],
  ["An email didn’t arrive", "Sign-in links and codes", "/docs/sign-in"],
  ["Delete my account", "And download your data first", "/docs/delete-account"]
];

const SUPPORT_TOP = `<section class="support-top" aria-label="Contact and common questions"><div class="support-contact"><p class="check-example-label">Contact us</p><a class="support-mail" href="mailto:support@seofixkit.com">support@seofixkit.com</a><p class="support-intro">${SUPPORT_REPLY_PROMISE.general} You can also reply to any SEO Fix Kit email.</p><a class="btn btn-secondary support-chat" href="mailto:support@seofixkit.com" data-chat-open>Chat with us</a></div><ul class="support-links">${SUPPORT_LINKS.map(
  ([name, line, href]) => `<li><a href="${href}"><strong>${name}</strong><span>${line}</span></a></li>`
).join("")}</ul></section>`;

const SUPPORT_CLOSER = `<section class="site-cta support-closer" data-theme="dark" aria-labelledby="support-closer-title"><h2 id="support-closer-title">Still need a hand?</h2><p>${SUPPORT_REPLY_PROMISE.general}</p><div class="site-cta-actions"><a class="btn btn-primary btn-lg" href="mailto:support@seofixkit.com">Email support</a><a class="btn btn-secondary btn-lg" href="/docs">Browse help articles</a></div></section>`;

const supportHtml = (origin, env = {}, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? { eyebrow: "Support", top: SUPPORT_TOP, legal: false, aside: true, end: SUPPORT_CLOSER } : null,
    origin,
    title: "Support: help with audits, billing and fixes",
    path: "/support",
    description:
      "Email support@seofixkit.com for help with audits, the Fix Pack, billing, refunds or security reports.",
    body: `
      <p${newLook ? " hidden" : ""}>Email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> with any question or problem, including an email you expected that never arrived. You can also reply to any SEO Fix Kit email; we use that thread to confirm the account is yours. ${SUPPORT_REPLY_PROMISE.general}</p>

      <h2>What to include</h2>
      <p>Include your account email, the site, the report link or ID, your checkout email if it is different, and the repair-queue item you are asking about. For a rerun question, say what changed on the site and when it shipped. For billing, include the receipt email, the payment date, and the plan.</p>

      <h2>Plans, cancellation and refunds</h2>
      <ul>
        <li>The Fix Pack covers one repair pass on one report, plus reruns that confirm what got fixed.</li>
        <li>${yearlyBillingOn(env) ? "Pro and Agency Workspace renew monthly or yearly, whichever you chose, until you cancel. Yearly plans get a reminder email before each renewal." : "Pro and Agency Workspace renew monthly until you cancel. Yearly billing is coming soon; yearly plans will get a reminder email before each renewal."} Cancel or pause any time under Billing in your account; you are not charged again.</li>
        <li>Refunds: a full Fix Pack refund on request within 14 days of payment if the repair pass has not started, and a full refund of your first Pro or Agency Workspace payment on request within 14 days. The full terms are on the <a href="${origin}/terms">terms page</a>.</li>
        <li>No ranking, traffic, or revenue promise is made.</li>
      </ul>

      <h2>Delivery expectations</h2>
      <p>The Fix Pack is deliberately narrow. We review the saved report, confirm which problems have evidence, prepare repair proposals, and keep delivery notes on the report. Some fixes come as ready-to-ship files, some as draft actions you approve, and some may be marked unsupported when we can’t do them safely yet. Nothing changes on your site unless you approve it: a CMS fix runs only after you preview it in your connected WordPress, Shopify or Webflow site, and every one can be undone; a GitHub fix arrives as a pull request that you review and merge yourself. We never merge code for you or keep your passwords.</p>

      <h2>Security and abuse</h2>
      <p>Include the affected page or route, your account email if relevant, the time, your browser, and steps to reproduce. Do not send secrets, private keys, passwords, payment card numbers, or production credentials by email. If a report shows data from a site or account you do not own, stop using it and email support right away so we can lock the report.</p>

      <h2>Ownership and deletion</h2>
      <p>SEO Fix Kit is for sites you own or are authorized to audit. We may pause audits, delete reports or revoke access when ownership is unclear, the target looks abusive, or a crawl could overload someone else’s site. To delete your account and its data, use Delete account under Billing in your account. To get a copy of your data, use Download my data in the same place, or email us from your account address.</p>
      <p>Last updated: December 4, 2026.</p>
    `
  });

const dpaHtml = (origin, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? {} : null,
    origin,
    title: "Data processing agreement",
    path: "/dpa",
    description:
      "The data processing agreement for agencies and businesses using SEO Fix Kit on client sites: roles, subprocessors, security, breaches and deletion.",
    body: `
      <p>This agreement applies when you (the "customer") use SEO Fix Kit to process personal data on behalf of your own clients or users, for example their Search Console data, team members' emails or audit-widget leads. It forms part of the <a href="${origin}/terms">terms</a>. It needs no signature; email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> if your procurement needs a countersigned copy.</p>

      <h2>Roles and scope</h2>
      <ul>
        <li>You are the controller. SEO Fix Kit is your processor and processes personal data only to provide the service, on your documented instructions, which are these terms and the settings you choose.</li>
        <li>Data subjects: your team members, your clients' staff whose data appears in connected accounts, and people who submit the audit widget on your site.</li>
        <li>Data types: email addresses, names you enter, site URLs and page content, Search Console and Google Analytics metrics, widget submissions, and access logs.</li>
        <li>Duration: while your account is active, then until deletion as described below.</li>
      </ul>

      <h2>Our commitments</h2>
      <ul>
        <li>Confidentiality: only people who need access to run or support the service can reach your data, and they are bound to keep it confidential.</li>
        <li>Security: all traffic uses TLS; connected-account tokens are encrypted with AES-GCM; access to admin tools needs a separate login; reports are private to your account unless you share them; the database is backed up daily.</li>
        <li>Personal data breaches: we tell you without undue delay, and within 72 hours of becoming aware, with what we know and what we are doing about it.</li>
        <li>Assistance: we help you answer data subject requests (access, correction, deletion) and with data protection impact assessments, as far as the service allows.</li>
        <li>Audits: we answer reasonable written security questionnaires once a year, or after a breach.</li>
        <li>Deletion: when you delete your account, we delete your personal data right away, except the payment records the law requires us to keep. Backup copies are used only to recover the service after a failure; if one is ever restored, deleted accounts are deleted again.</li>
      </ul>

      <h2>Subprocessors</h2>
      <p>You authorise these subprocessors. We tell you by email at least 30 days before adding a new one, and you may object or cancel with a pro-rated refund.</p>
      <ul>
        <li>Cloudflare, Inc.: hosting, database, storage, email delivery and browser rendering.</li>
        <li>Dodo Payments: checkout and billing as merchant of record (Shopify for stores that install from the Shopify App Store).</li>
${[...SEARCH_DATA_SUBPROCESSORS, ...AI_SUBPROCESSORS].map((row) => `        <li>${row.name}: ${row.purpose}</li>`).join("\n")}
      </ul>
      <p>Transfers outside your country rely on the Standard Contractual Clauses each subprocessor offers. SEO Fix Kit is operated from India.</p>
      <p>Last updated: December 8, 2026.</p>
    `
  });

const securityTxt = (origin, now = new Date()) => {
  const expires = new Date(now.getTime() + 180 * 86_400_000);
  expires.setUTCHours(0, 0, 0, 0);
  return `Contact: mailto:support@seofixkit.com
Expires: ${expires.toISOString().replace(".000Z", "Z")}
Preferred-Languages: en
Policy: ${origin}/support
Canonical: ${origin}/.well-known/security.txt
`;
};

const listItems = (items) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

const strengthBox = (tool, items, ours) =>
  `<div class="${ours ? "vs-ours" : ""}"><h3>${escapeHtml(tool)} is stronger at</h3><ul>${listItems(items)}</ul></div>`;

const externalLink = (href, text) =>
  `<a href="${escapeHtml(href)}" rel="nofollow noopener" target="_blank">${escapeHtml(text)}</a>`;

const comparisonSources = (page) => {
  const links = page.sources.map((source) => externalLink(source.url, source.label));
  const checked = [...new Set(page.sources.map((source) => source.checked))]
    .map((date) => `<time datetime="${date}">${longDate(date)}</time>`)
    .join(" and ");
  const named = links.length > 1 ? `${links.slice(0, -1).join(", ")} and ${links.at(-1)}` : links[0];
  return `Facts about ${escapeHtml(page.rival)} come from its own ${named}, checked on ${checked}; check them for current prices.`;
};

const ourPlanCosts = (prices) => {
  const pro = prices[OFFER_KEYS.MONITORING];
  const agency = prices[OFFER_KEYS.AGENCY_WORKSPACE];
  const sites = `up to ${PAID_AGENCY_LIMITS.clientSites} client sites and ${PAID_AGENCY_LIMITS.teamSeats} team seats`;
  const proSites = `up to ${PAID_MONITOR_LIMIT} monitored sites`;
  return pro && agency
    ? `SEO Fix Kit's Agency Workspace is ${agency} for ${sites}, and Pro is ${pro} for ${proSites}.`
    : `SEO Fix Kit's Agency Workspace covers ${sites}, and Pro covers ${proSites}; both prices are on the pricing page and at checkout.`;
};

const comparisonCosts = (origin, page, prices) =>
  page.costs
    ? `
      <section class="band">
        <h2>What each costs</h2>
        <p>${escapeHtml(page.costs)}</p>
        <p>${ourPlanCosts(prices)} A one-time Fix Pack unlocks a single report. See <a href="${origin}/pricing#plans">pricing</a>.</p>
      </section>`
    : "";

const comparisonHtml = (origin, slug, { newLook = false } = {}, prices = {}) => {
  const page = COMPARISONS.find((item) => item.slug === slug);
  if (!page) return null;
  const strengths = newLook
    ? `<div class="vs-strengths">${strengthBox(page.rival, page.theyWin, false)}${strengthBox("SEO Fix Kit", page.weWin, true)}</div>`
    : `<div class="table-scroll" tabindex="0" role="region" aria-label="Strengths compared">
          <table class="view-compare">
            <caption>Strengths of ${escapeHtml(page.rival)} and SEO Fix Kit</caption>
            <thead><tr><th scope="col">Strength</th><th scope="col">Stronger tool</th></tr></thead>
            <tbody>${[
              ...page.theyWin.map((item) => [item, page.rival]),
              ...page.weWin.map((item) => [item, "SEO Fix Kit"])
            ]
              .map(([item, tool]) => `<tr><td>${escapeHtml(item)}</td><td>${escapeHtml(tool)}</td></tr>`)
              .join("")}</tbody>
          </table>
        </div>`;
  return publicProductPageHtml({
    origin,
    path: `/vs/${page.slug}`,
    title: `SEO Fix Kit vs ${page.rival}`,
    description: `How SEO Fix Kit compares with ${page.rival}: what each does better, why teams look for ${articleFor(page.rival)} ${page.rival} alternative, and which to pick.`,
    eyebrow: "Compare",
    heading: `SEO Fix Kit vs ${page.rival}`,
    lead: page.summary,
    body: `
      <section class="band">
        <h2>Where each tool is stronger</h2>
        ${strengths}
      </section>
      <section class="band" id="switching">
        <h2>Why teams look for ${articleFor(page.rival)} ${escapeHtml(page.rival)} alternative</h2>
        <ul class="check-list">${listItems(page.whySwitch)}</ul>
      </section>${comparisonCosts(origin, page, prices)}
      <section class="band">
        <h2>Which to pick</h2>
        <p>${escapeHtml(page.bestFor)}</p>
        <p>${page.sources ? comparisonSources(page) : `Facts about ${escapeHtml(page.rival)} come from <a href="${escapeHtml(page.rivalUrl)}" rel="nofollow noopener">its own site</a> as of December 2026; check it for current prices.`} <a href="${origin}/check">Check a page free</a> to see SEO Fix Kit's evidence for yourself.</p>
        <p>Other comparisons: ${COMPARISONS.filter((item) => item.slug !== page.slug)
          .map((item) => `<a href="${origin}/vs/${item.slug}">vs ${escapeHtml(item.rival)}</a>`)
          .join(" · ")}.</p>
        <p>See <a href="${origin}/vs">every comparison</a>.</p>
      </section>`
  });
};

const WEEK_TOP_ITEMS = 3;

const changelogFold = (week) => {
  const [first, ...rest] = week.entries;
  const more = [{ ...first, items: first.items.slice(WEEK_TOP_ITEMS), anchored: false }, ...rest].filter(
    (entry) => entry.items.length
  );
  const count = more.reduce((sum, entry) => sum + entry.items.length, 0);
  return `
        <ul class="week-top" id="${first.date}">${listItems(first.items.slice(0, WEEK_TOP_ITEMS))}</ul>${
          count
            ? `
        <details class="fold"><summary>${count} more change${count === 1 ? "" : "s"} this week</summary>${changelogDays({ entries: more })}
        </details>`
            : ""
        }`;
};

const changelogDays = (week) =>
  week.entries
    .map(
      (entry) => `
        <h3${entry.anchored === false ? "" : ` id="${entry.date}"`}><time datetime="${entry.date}">${longDate(entry.date)}</time></h3>
        <ul class="check-list">${listItems(entry.items)}</ul>`
    )
    .join("");

const changelogHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/changelog",
    title: "Changelog",
    description: "What's new in SEO Fix Kit: new checks, integrations and fixes, newest first.",
    eyebrow: "Changelog",
    heading: "What’s new",
    lead: "New checks, integrations and fixes, newest first.",
    body: changelogWeeks()
      .map(
        (week) => `
      <section class="band changelog-week" id="week-${week.start}">
        <h2>Week of <time datetime="${week.start}">${longDate(week.start)}</time></h2>${newLook && week.entries[0]?.items.length ? changelogFold(week) : changelogDays(week)}
      </section>`
      )
      .join("")
  });

const weekStart = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
};

const changelogWeeks = () => {
  const weeks = [];
  for (const entry of CHANGELOG) {
    const start = weekStart(entry.date);
    if (weeks.at(-1)?.start !== start) weeks.push({ start, entries: [] });
    weeks.at(-1).entries.push(entry);
  }
  return weeks;
};

const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });

const blogFeedLink = (origin) =>
  `<link rel="alternate" type="application/rss+xml" title="SEO Fix Kit blog" href="${origin}/blog/feed.xml" />`;

const blogIndexHtml = (origin, { newLook = false } = {}) =>
  publicProductPageHtml({
    origin,
    path: "/blog",
    headLinks: blogFeedLink(origin),
    title: "Blog: guides to technical SEO and AI search",
    description: "Practical guides to technical SEO and AI search readiness from the SEO Fix Kit team.",
    eyebrow: "Blog",
    heading: "Guides to fixing what search engines and AI see",
    lead: "The SEO Fix Kit blog has short, practical guides to the problems our audits find most often, and how to fix them.",
    body: `
      <section class="band"><ul class="check-list${newLook ? " post-grid" : ""}">${BLOG_POSTS.map((post, index) =>
        newLook
          ? `
        <li class="post-row"><time datetime="${post.date}">${longDate(post.date)}</time><a href="${origin}/blog/${post.slug}">${escapeHtml(post.title)}</a><span>${escapeHtml(post.description)}</span> ${index === 0 ? `<p class="post-read">${readingMinutes(post)} min read</p>` : ""}</li>`
          : `
        <li><a href="${origin}/blog/${post.slug}">${escapeHtml(post.title)}</a><br /><span>${escapeHtml(post.description)}</span> <time datetime="${post.date}">${longDate(post.date)}</time></li>`
      ).join("")}</ul>
      <p><a href="${origin}/blog/feed.xml">RSS feed</a></p></section>`
  });

const READING_WORDS_PER_MINUTE = 230;

export const readingMinutes = (post) => {
  const text = [
    post.title,
    post.description,
    ...post.sections.flatMap((section) => [section.heading, ...section.paragraphs])
  ];
  const words = text.join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / READING_WORDS_PER_MINUTE));
};

export const blogParagraphHtml = (line) =>
  String(line)
    .split(/`([^`]+)`/)
    .map((part, index) => (index % 2 ? `<code>${escapeHtml(part)}</code>` : escapeHtml(part)))
    .join("");

const BLOG_CODE_STYLE = `
      .band p code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: 4px; color: var(--ink); font-size: .875em; overflow-wrap: anywhere; padding: .1em .35em; }`;

const blogPostHtml = (origin, slug, { newLook = false } = {}) => {
  const post = BLOG_POSTS.find((item) => item.slug === slug);
  if (!post) return null;
  const url = `${origin}/blog/${post.slug}`;
  return publicProductPageHtml({
    origin,
    mainClass: newLook ? "nl-article" : "",
    extraStyle: BLOG_CODE_STYLE,
    path: `/blog/${post.slug}`,
    headLinks: blogFeedLink(origin),
    title: post.title,
    description: post.description,
    eyebrow: "Blog",
    heading: post.title,
    lead: post.description,
    byline: newLook
      ? `Published <time datetime="${post.date}">${longDate(post.date)}</time> by the <span class="nowrap">SEO Fix Kit</span> team · ${readingMinutes(post)} min read`
      : `Published <time datetime="${post.date}">${longDate(post.date)}</time> by the SEO Fix Kit team`,
    body: `${post.sections
      .map(
        (section) => `
      <section class="band">
        <h2>${escapeHtml(section.heading)}</h2>
        ${section.paragraphs.map((line) => `<p>${blogParagraphHtml(line)}</p>`).join("")}
      </section>`
      )
      .join("")}
      ${
        newLook
          ? `<section class="band post-end"><p class="post-back"><a href="${origin}/blog" class="link-arrow">All guides <span class="arrow" aria-hidden="true">→</span></a></p></section>`
          : `<section class="band"><p><a href="${origin}/check">Check one page free</a> or <a href="${origin}/blog">read more guides</a>.</p></section>`
      }`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        headline: post.title,
        description: post.description,
        datePublished: post.date,
        dateModified: post.date,
        url,
        mainEntityOfPage: url,
        image: `${origin}/og-image.png`,
        author: { "@type": "Organization", name: "SEO Fix Kit", url: origin },
        publisher: { "@type": "Organization", name: "SEO Fix Kit", url: origin }
      }
    ]
  });
};

const xmlText = (value = "") =>
  String(value).replace(/[<>&]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[char]);

const blogFeed = (origin) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>SEO Fix Kit blog</title>
    <link>${origin}/blog</link>
    <description>Practical guides to technical SEO and AI search readiness.</description>
${BLOG_POSTS.map(
  (post) => `    <item>
      <title>${xmlText(post.title)}</title>
      <link>${origin}/blog/${post.slug}</link>
      <guid>${origin}/blog/${post.slug}</guid>
      <pubDate>${new Date(`${post.date}T00:00:00Z`).toUTCString()}</pubDate>
      <description>${xmlText(post.description)}</description>
    </item>`
).join("\n")}
  </channel>
</rss>
`;

const termsHtml = (origin, env = {}, { newLook = false } = {}) =>
  policyPageHtml({
    preview: newLook ? {} : null,
    origin,
    title: "Terms of service for audits and subscriptions",
    path: "/terms",
    description:
      "The terms for using SEO Fix Kit: audits, the Fix Pack, Pro and Agency Workspace plans, renewals, cancellation, refunds and liability.",
    body: `
      <p>These terms govern your use of SEO Fix Kit at seofixkit.com ("the service", "we", "us"). By creating an account, running an audit, or buying a Fix Pack or a plan you agree to them. Contact: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</p>

      <h2>The service</h2>
      <ul>
        <li>SEO Fix Kit provides SEO audits, a one-time Fix Pack (one repair pass on the confirmed problems in one report, plus reruns that confirm the fixes), and plans billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly (yearly billing is coming soon)"}: Pro, which unlocks every report you run, and Agency Workspace, which adds client branding, the audit widget and more client sites. The <a href="${origin}/pricing">pricing page</a> lists what each includes.</li>
        <li>Fixes reach your site only when you approve them: a previewed CMS change you can undo, or a GitHub pull request you merge yourself.</li>
        <li>Reports are diagnostic. They reflect what the crawl and browser render could observe at scan time and may miss issues outside that scope.</li>
        <li>No ranking, indexing, traffic, revenue, or search-engine outcome is promised or implied, before or after repairs.</li>
        <li>We improve the service continuously. If we remove a feature a paid plan includes, we tell you first and you may cancel with a pro-rated refund.</li>
      </ul>

      <h2>Acceptable use</h2>
      <ul>
        <li>Audit only sites you own or are explicitly authorized to audit. Site verification exists to enforce this.</li>
        <li>Self-serve audits are rate-limited and may be paused for abuse, excessive load, security concerns, or unsupported sites.</li>
        <li>Do not use the service to probe, attack, or overload third-party sites or infrastructure.</li>
      </ul>

      <h2 id="refunds">Payments and refunds</h2>
      <ul>
        <li>Checkout, payment processing, currency handling, refunds, and disputes are processed by Dodo Payments as merchant of record. The price shown at checkout is the price charged.</li>
        <li>Referral discounts, when offered: someone who signs up through your referral link gets one discount on their first Fix Pack, and when they pay you get one discount on your next Fix Pack or first month of Pro. Discounts are applied at checkout, can't be exchanged for cash, and are not earned on your own purchases, test orders or refunded payments.</li>
        <li>If your Fix Pack repair pass has not started, you may request a full refund within 14 days of payment by emailing <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</li>
        <li>After repair work has started or been delivered, refund requests are reviewed against the payment record, the report proof, and the fulfillment state, and may be granted in full, in part, or declined.</li>
        <li>If payment succeeds but the repair queue cannot start, you are entitled to a full refund.</li>
        <li>If you install from the Shopify App Store, Shopify bills you under its own terms and these refund rules apply to what Shopify lets us refund.</li>
      </ul>

      <h2>Pro and Agency Workspace plans</h2>
      <ul>
        <li>${yearlyBillingOn(env) ? "You choose monthly or yearly billing at checkout." : "Plans are billed monthly today. Yearly billing is coming soon; once it is offered you choose monthly or yearly at checkout."} Monthly plans are billed in advance and renew automatically on the same day each month. Yearly plans are billed for the whole year in advance and renew automatically for another year on the same date. Both renew until you cancel, at the price shown at checkout plus any tax. Where yearly billing is offered it costs less than twelve monthly payments; the <a href="${origin}/pricing">pricing page</a> shows the prices.</li>
        <li>We email yearly subscribers 15 to 45 days before each yearly renewal with the date, the amount and how to cancel, and we email monthly subscribers a reminder of their renewal terms once a year.</li>
        <li>Cancel any time under Billing in your account, in one step, or by emailing support. Cancelling stops all future charges and your plan stays on until the end of the period you paid for. We email you to confirm the cancellation. Payments already made for a started month or year are not refunded, except as below or where the law requires.</li>
        <li>You can pause a monthly or yearly plan for 1 to 3 months instead of cancelling. You are not charged while paused, and the plan resumes automatically at the end of the pause.</li>
        <li>When we offer a free Pro trial, checkout shows its length. You add a card, nothing is charged during the trial, and Pro then renews automatically at the price shown at checkout unless you cancel before the trial ends. We email you a couple of days before it ends. One trial per person. During a trial the paid-data allowance is $1 and AI visibility tracks one site.</li>
        <li>You may request a full refund of your first plan payment within 14 days of paying, monthly or yearly.</li>
        <li>We refund in full any charge made after you cancelled, and any duplicate charge.</li>
        <li>If a payment fails, we retry it and email you; the plan goes on hold until the card is updated.</li>
        <li>If a renewal price goes up, we email you at least 30 days before the higher price applies, so you can cancel first.</li>
        <li>On Pro and Agency Workspace, every report is kept for 12 months after it runs. When a plan ends, reports you ran on it stay readable for 14 days and are kept for 30 days, then deleted; start a plan again within those 30 days and they are kept for 12 months again. Features that need the plan lock again.</li>
      </ul>

      <h2>Your data and connected accounts</h2>
      <ul>
        <li>You own your reports and the data you import. The <a href="${origin}/privacy">privacy page</a> says what we collect and who processes it, and the <a href="${origin}/dpa">data processing agreement</a> applies when you use the service for clients.</li>
        <li>Connected accounts (Google, Bing, GitHub, Shopify, WordPress, Webflow) are used only for the site you connect, and you can disconnect them at any time.</li>
      </ul>

      <h2>Liability</h2>
      <ul>
        <li>The service is provided "as is" without warranties of any kind to the extent permitted by law.</li>
        <li>You remain responsible for changes you (or your developers) make to your site, including changes based on our reports and briefs.</li>
        <li>To the extent permitted by law, our total liability for any claim related to the service is limited to the amount you paid us in the three months before the claim, and we are not liable for indirect, incidental, or consequential damages, including lost profits or lost rankings.</li>
      </ul>

      <h2>General</h2>
      <ul>
        <li>We may update these terms; material changes will be reflected on this page with a new date. Continued use after a change means acceptance.</li>
        <li>These terms are governed by the laws of India, without regard to conflict-of-law rules.</li>
        <li>Questions about these terms or your account: <a href="mailto:support@seofixkit.com">support@seofixkit.com</a>.</li>
      </ul>
      <p>Last updated: December 5, 2026.</p>
    `
  });

const TITLE_WIDTH = 65;
const DESCRIPTION_MAX = 165;

export function brandedTitle(title) {
  return `${title} - SEO Fix Kit`;
}

export function fitTitle(...candidates) {
  return candidates.find((candidate) => brandedTitle(candidate).length <= TITLE_WIDTH) || candidates.at(-1);
}

export function fitDescription(description) {
  const text = String(description || "");
  if (text.length <= DESCRIPTION_MAX) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)/g) || [];
  let kept = "";
  for (const sentence of sentences) {
    if ((kept + sentence).trim().length > DESCRIPTION_MAX) break;
    kept += sentence;
  }
  if (kept.trim().length >= 70) return kept.trim();
  return `${text.slice(0, DESCRIPTION_MAX - 1).replace(/[\s,;:]+\S*$/, "")}…`;
}

const LAST_UPDATED = /\n\s*<p>(Last updated: [^<]*)<\/p>/;

const legalContents = (body) => {
  let index = 0;
  const entries = [];
  const numbered = body.replace(/<h2((?:\s[a-z-]+="[^"]*")*)>([\s\S]*?)<\/h2>/g, (whole, attrs, text) => {
    index += 1;
    const id = /\sid="([^"]*)"/.exec(attrs)?.[1] || `section-${index}`;
    entries.push(`<li><a href="#${id}">${text.trim()}</a></li>`);
    return /\sid="/.test(attrs) ? whole : `<h2${attrs} id="${id}">${text}</h2>`;
  });
  if (entries.length < 3) return { body: numbered, toc: "" };
  return {
    body: numbered,
    toc: `<nav class="legal-toc" aria-label="On this page"><p>On this page</p><ol>${entries.join("")}</ol></nav>`
  };
};

const contentsLayout = (body, top = "") => {
  const contents = legalContents(body);
  return contents.toc
    ? `<div class="legal-layout"><div class="legal-body">${top}
      ${contents.body}</div>${contents.toc}</div>`
    : `${top}
      ${body}`;
};

const policyPreviewMain = ({ title, body, eyebrow = "Legal", top = "", legal = true, aside = false, end = "" }) => {
  const updated = LAST_UPDATED.exec(body)?.[1];
  const rest = body.replace(LAST_UPDATED, "");
  const heading = `<p class="eyebrow">${eyebrow}</p>
      <h1>${escapeHtml(title)}</h1>${updated ? `<p class="byline">${updated}</p>` : ""}`;
  if (aside)
    return `<main class="hero-light nl-prose aside-page" id="main"><div class="aside-page-head">
      ${heading}
    </div>${top}<div class="aside-page-body">
      ${rest}
    </div>${end}</main>`;
  const head = `${heading}${top}`;
  if (!legal)
    return `<main class="hero-light nl-prose" id="main">
      ${head}
      ${rest}
    </main>`;
  const contents = legalContents(rest);
  return `<main class="hero-light legal-page nl-prose" id="main"><div class="legal-body">
      ${head}
      ${contents.body}
    </div>${contents.toc}</main>`;
};

const policyPageHtml = ({ origin, title, description, body: copy, path = "/", preview = null }) => {
  const body = curlyQuotesHtml(copy);
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(brandedTitle(title))}</title>
    <meta name="description" content="${escapeHtml(fitDescription(description))}" />
${pageSocialHead({ origin, title: brandedTitle(title), description: fitDescription(description), path })}
    <style>
      body { margin: 0; min-width: 0; }
      main { margin: 0 auto; max-width: 760px; padding: clamp(40px, 6vw, 72px) 22px 24px; min-width: 0; }
      .eyebrow { margin: 0 0 16px; }
      h1 { font-size: clamp(36px, 5.5vw, 56px); line-height: var(--leading-heading); margin: 0 0 32px; overflow-wrap: break-word; }
      h2 { font-size: clamp(20px, 3vw, 24px); line-height: 1.25; margin: 40px 0 12px; overflow-wrap: break-word; }
      p, li { color: var(--ink-soft); font-size: 17px; line-height: 1.65; overflow-wrap: anywhere; }
      ul { padding-left: 22px; }
      li + li { margin-top: 8px; }
      @media (max-width: 760px) { main { padding-top: 32px; } }
    </style>
  </head>
  <body>
    ${siteHeader(origin, path)}
    ${
      preview
        ? policyPreviewMain({ title, body, ...preview })
        : `<main class="hero-light" id="main">
      <h1>${escapeHtml(title)}</h1>
      ${body}
    </main>`
    }
    ${siteFooter(origin)}
  </body>
</html>`;
};

const SYSTEM_THEME_SCRIPT = `
    <script nonce="__SFK_NONCE__">try{if(!document.documentElement.dataset.look&&matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.dataset.theme="dark"}catch(e){}</script>`;

const LOST_PAGE_STYLE = `      main { margin: 0 auto; max-width: 1120px; min-width: 0; padding: clamp(40px, 6vw, 72px) 22px 64px; }
      .lost { align-items: center; display: grid; gap: clamp(32px, 5vw, 64px); grid-template-columns: minmax(0, 1.1fr) minmax(0, .9fr); }
      h1 { font-size: var(--text-display); line-height: var(--leading-display); margin: 16px 0 20px; min-width: 0; overflow-wrap: break-word; }
      p { color: var(--ink-soft); font-size: 18px; line-height: 1.6; margin: 0; overflow-wrap: anywhere; }
      .links { align-items: center; display: flex; flex-wrap: wrap; gap: 12px; margin: 32px 0 0; min-width: 0; }
      .result { background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-lg); min-width: 0; overflow: hidden; }
      .result-bar { align-items: center; border-bottom: 1px solid var(--line); color: var(--ink-muted); display: flex; font-family: var(--font-mono); font-size: 12px; gap: 10px; padding: 12px 16px; }
      .result-bar i { background: var(--line-strong); border-radius: 50%; display: inline-block; height: 8px; width: 8px; }
      .result-body { display: grid; gap: 12px; padding: 20px; }
      .result-row { align-items: center; background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius); display: flex; gap: 12px; justify-content: space-between; min-width: 0; padding: 12px 14px; }
      .result-row code { color: var(--ink); font-size: 13px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .result-row .chip { flex: none; white-space: nowrap; }
      .chip { border-radius: var(--radius-full); flex: none; font-size: 12px; font-weight: 600; padding: 3px 9px; }
      .chip-bad { background: var(--error-surface); color: var(--error); }
      .chip-ok { background: var(--success-surface); color: var(--success); }
      .result-fix { color: var(--ink-muted); font-size: 14px; }
      .result-fix strong { color: var(--ink); font-weight: 600; }
      @media (max-width: 860px) { .lost { grid-template-columns: 1fr; } .result { margin: 0; } }
      @media (max-width: 520px) { .links { align-items: stretch; flex-direction: column; } .links .btn { width: 100%; } .result-bar { gap: 6px; padding: 12px; } .result-bar span { white-space: nowrap; } .result-body { padding: 14px; } .result-row { padding: 10px 12px; } .result-row code { overflow-wrap: anywhere; white-space: normal; } }
`;

// upstream: https://developers.cloudflare.com/workers/static-assets/routing/ — Cloudflare serves dist/404.html for unknown paths when "not_found_handling" is "404-page".
function notFoundHtml(origin = "") {
  const description =
    "This page does not exist on SEO Fix Kit. Go to the homepage, check a page for free, or contact support.";
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Page not found - SEO Fix Kit</title>
    <meta name="description" content="${description}" />
    <meta name="robots" content="noindex, nofollow" />
    <link rel="canonical" href="https://seofixkit.com/" />${publicAssetHead("https://seofixkit.com", { chat: false, followsDark: true })}${SYSTEM_THEME_SCRIPT}
    <style>
${LOST_PAGE_STYLE}    </style>
  </head>
  <body class="error-page">
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <section class="lost">
        <div class="enter">
          <p class="kicker">404 · Page not found</p>
          <h1>Nothing to fix here.</h1>
          <p>We couldn’t find that page. It may have moved, or the link may be out of date.</p>
          <nav class="links" aria-label="Alternative pages">
            <a class="btn btn-primary" href="${origin}/">Go to homepage</a>
            <a class="btn btn-secondary" href="${origin}/check">Check a page</a>
            <a class="btn btn-ghost" href="${origin}/support">Contact support</a>
          </nav>
        </div>
        <figure class="result enter" style="--enter-delay: 120ms" aria-label="This address, checked">
          <div class="result-bar"><i></i><i></i><i></i><span>seofixkit.com · 1 page checked</span></div>
          <div class="result-body">
            <div class="result-row"><code data-lost-path>/this-page</code><span class="chip chip-bad">404</span></div>
            <div class="result-row"><code>Linked from somewhere</code><span class="chip chip-bad">Broken link</span></div>
            <div class="result-row"><code>seofixkit.com/</code><span class="chip chip-ok">200 OK</span></div>
            <p class="result-fix"><strong>Suggested fix:</strong> start from the homepage.</p>
          </div>
        </figure>
      </section>
    </main>
    ${siteFooter(origin)}
    <script nonce="__SFK_NONCE__">
      for (const el of document.querySelectorAll("[data-lost-path]")) el.textContent = location.pathname;
    </script>
  </body>
</html>`;
}

const ERROR_PAGE_STYLE = `      .chip-warn { background: var(--warning-surface); color: var(--warning); }
      .chip-plain { background: var(--surface-strong); color: var(--ink-soft); }
      .ref { color: var(--ink-muted); font-size: 15px; line-height: 1.6; margin: 24px 0 0; }
      .ref a { color: var(--ink); }
      .ref code { background: var(--surface-sunken); border: 1px solid var(--line); border-radius: var(--radius-sm); color: var(--ink); font-family: var(--font-mono); font-size: 13px; padding: 2px 6px; user-select: all; white-space: nowrap; }
      .ref-copy { margin-left: 4px; vertical-align: baseline; }
`;

const errorPageHead = (title, description) => `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} - SEO Fix Kit</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <meta name="robots" content="noindex, nofollow" />${publicAssetHead("https://seofixkit.com", { rum: false, chat: false, followsDark: true })}${SYSTEM_THEME_SCRIPT}
    <style>
${LOST_PAGE_STYLE}${ERROR_PAGE_STYLE}    </style>`;

const COPY_REFERENCE_SCRIPT = `<script nonce="__SFK_NONCE__">
      for (const button of document.querySelectorAll("[data-copy-ref]")) {
        if (!navigator.clipboard) continue;
        button.hidden = false;
        button.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(button.dataset.copyRef);
            button.textContent = "Copied";
          } catch {
            button.textContent = "Select and copy";
          }
        });
      }
    </script>`;

function serverErrorHtml({ origin = "", path = "/", retryHref = path, reference = "" } = {}) {
  const ref = escapeHtml(reference);
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>${errorPageHead("Something went wrong", "SEO Fix Kit hit an error loading this page. Try again in a moment, or check the status page.")}
  </head>
  <body class="error-page">
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <section class="lost">
        <div class="enter">
          <p class="kicker">500 · Server error</p>
          <h1>Something went wrong on our end.</h1>
          <p>This page hit an error on our server. It wasn’t anything you did. Try again in a moment; most errors like this clear up on their own.</p>
          <nav class="links" aria-label="What to do next">
            <a class="btn btn-primary" href="${escapeHtml(retryHref)}">Try again</a>
            <a class="btn btn-secondary" href="${origin}/">Go to homepage</a>
            <a class="btn btn-ghost" href="${origin}/status">System status</a>
          </nav>${
            ref
              ? `
          <p class="ref">Still not working? Email <a href="mailto:support@seofixkit.com?subject=${encodeURIComponent(`Error ${reference}`)}">support@seofixkit.com</a> and quote reference <code>${ref}</code><button class="btn btn-ghost btn-sm ref-copy" type="button" data-copy-ref="${ref}" hidden>Copy</button></p>`
              : ""
          }
        </div>
        <figure class="result enter" style="--enter-delay: 120ms" aria-label="This request, checked">
          <div class="result-bar"><i></i><i></i><i></i><span>seofixkit.com · 1 request</span></div>
          <div class="result-body">
            <div class="result-row"><code>${escapeHtml(path)}</code><span class="chip chip-bad">500</span></div>
            <div class="result-row"><code>Your connection</code><span class="chip chip-ok">OK</span></div>
            <div class="result-row"><code>Our server</code><span class="chip chip-bad">Error logged</span></div>
            <p class="result-fix"><strong>Suggested fix:</strong> try again in a minute.</p>
          </div>
        </figure>
      </section>
    </main>
    ${siteFooter(origin)}
    ${COPY_REFERENCE_SCRIPT}
  </body>
</html>`;
}

/** @param {number} seconds */
function roughWait(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 90) return minutes === 1 ? "about a minute" : `about ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "about an hour" : `about ${hours} hours`;
}

/** @param {number} seconds */
function shortWait(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return minutes < 90 ? `~${minutes} min` : `~${Math.round(minutes / 60)} h`;
}

/** @param {string} origin */
const maintenanceHeader = (origin) => `<a class="site-skip" href="#main">Skip to content</a>
    <header class="site-header">
      <div class="site-header-inner">
        <span class="brand">SEO Fix Kit</span>
        <div class="site-header-actions" style="margin-left: auto">
          <a class="btn btn-secondary btn-sm" href="${origin}/status">System status</a>
        </div>
      </div>
    </header>`;

const maintenanceFooter = () => `<footer class="site-foot">
        <div class="site-foot-brand">
          <span class="brand">SEO Fix Kit</span>
          <p>${SITE_TAGLINE}</p>
        </div>
      </footer>`;

function maintenanceHtml({ origin = "", retryHref = "/", retryAfterSeconds = 600 } = {}) {
  const wait = roughWait(retryAfterSeconds);
  return `<!doctype html>
<html lang="en" data-theme="light">
  <head>${errorPageHead("Down for maintenance", "SEO Fix Kit is down for planned maintenance and will be back shortly.")}
  </head>
  <body class="error-page">
    ${maintenanceHeader(origin)}
    <main class="hero-light" id="main">
      <section class="lost">
        <div class="enter">
          <p class="kicker">503 · Planned maintenance</p>
          <h1>We’ll be right back.</h1>
          <p>SEO Fix Kit is down for planned maintenance. We expect to be back in ${wait}. Your account and reports are untouched while we work.</p>
          <nav class="links" aria-label="What to do next">
            <a class="btn btn-primary" href="${escapeHtml(retryHref)}">Try again</a>
            <a class="btn btn-secondary" href="${origin}/status">System status</a>
            <a class="btn btn-ghost" href="mailto:support@seofixkit.com">Email support</a>
          </nav>
          <p class="ref" data-auto-retry="${Math.max(30, Math.round(retryAfterSeconds))}">This page tries again by itself, so you can leave it open.</p>
        </div>
        <figure class="result enter" style="--enter-delay: 120ms" aria-label="Service state">
          <div class="result-bar"><i></i><i></i><i></i><span>seofixkit.com · status</span></div>
          <div class="result-body">
            <div class="result-row"><code>App and API</code><span class="chip chip-warn">Paused</span></div>
            <div class="result-row"><code>Your data</code><span class="chip chip-ok">Untouched</span></div>
            <div class="result-row"><code>Expected back</code><span class="chip chip-plain">${shortWait(retryAfterSeconds)}</span></div>
            <p class="result-fix"><strong>Live updates:</strong> <a href="${origin}/status">seofixkit.com/status</a></p>
          </div>
        </figure>
      </section>
    </main>
    ${maintenanceFooter()}
    <script nonce="__SFK_NONCE__">
      for (const el of document.querySelectorAll("[data-auto-retry]")) {
        setTimeout(() => location.reload(), Number(el.dataset.autoRetry) * 1000);
      }
    </script>
  </body>
</html>`;
}

export {
  SOCIAL_IMAGE_HEIGHT,
  aboutHtml,
  SOCIAL_IMAGE_PATH,
  SOCIAL_IMAGE_WIDTH,
  aiAnswerReadinessHtml,
  demoHtml,
  faqList,
  homeMarkdown,
  llmsText,
  maintenanceHtml,
  methodologyHtml,
  notFoundHtml,
  serverErrorHtml,
  pricingHtml,
  policyPageHtml,
  privacyHtml,
  dpaHtml,
  securityTxt,
  comparisonHtml,
  changelogHtml,
  blogIndexHtml,
  blogPostHtml,
  blogFeed,
  checkExampleHtml,
  proofCaseHtml,
  proofCaseMarkdown,
  publicAssetHead,
  publicProductPageHtml,
  renderedVsStaticAuditHtml,
  siteCtaBand,
  nextStepLinks,
  siteFooter,
  siteHeader,
  shopifySeoAuditHtml,
  socialImageMeta,
  smallBusinessSeoAuditHtml,
  supportHtml,
  termsHtml
};
