import { WEBHOOK_EVENTS } from "../../../shared/webhook-events.js";
import { SHOPIFY_AUDIT_SAMPLE } from "../../../shared/shopify-audit-sample.js";
import { FREE_TOOLS } from "../../../shared/free-tools/catalog.js";
import { trackedEnginesText } from "../../lib/ai-answer-engines.js";
import { COMPARISONS } from "../../../shared/acquisition-pages.js";
import { GLOSSARY } from "../../../shared/glossary.js";
import { AI_FAN_OUT_CLAUSE } from "../../../shared/subprocessors.js";
import { BLOG_POSTS } from "../../../shared/blog-posts.js";
import { HELP_ARTICLES } from "../../../shared/help-articles.js";
import { dataForSeoOn, rankTrackingOn } from "../../lib/rank-tracking.js";
import { yearlyBillingOn } from "./layout.js";
import { referralsOn } from "../../lib/referrals.js";
import { reportDomainsOn } from "../../lib/report-domain-claims.js";
import { FIX_PACK_RERUN_SENTENCE } from "../../../shared/offers.js";

const UNNAMED_WHILE_OFF = { referrals: referralsOn, "report-domains": reportDomainsOn };

/** @param {(typeof HELP_ARTICLES)[number]} article
 * @param {object} env */
const helpLinkName = ({ slug, title }, env) => {
  const on = UNNAMED_WHILE_OFF[/** @type {keyof typeof UNNAMED_WHILE_OFF} */ (slug)];
  return on && !on(env) ? `/docs/${slug}` : title;
};

/** @param {string} origin */
export const llmsText = (origin, env = {}) => `# SEO Fix Kit

SEO Fix Kit is a self-serve SEO and AI-search audit that renders every page in a real browser, shows the evidence for each problem, and ships the fixes as ready-to-ship files or, where the owner connects them, as a GitHub pull request or a previewed WordPress, Shopify or Webflow change that can be undone. A rerun confirms what got fixed.

How buying works: the audit is free and shows a site's score and names every problem it found, by area and severity. A one-time Fix Pack unlocks one report with the pages, evidence and fix files for every problem. Pro (billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly; yearly billing is coming soon"}) unlocks every report you run, weekly re-audits and one-click CMS fixes. Data features such as Search Console, AI visibility tracking, keyword volumes and rank tracking are listed on /pricing only while they are switched on, so check there for what is live. Agency Workspace (billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly"}) adds client branding, report domains, the lead-capture audit widget and 25 client sites. Prices are on /pricing.

## Pages
- [Home](https://seofixkit.com/): Homepage: what the audit checks, how fixes ship, and the free check.
- [Free page check](https://seofixkit.com/check): Anonymous one-page browser-rendered SEO audit. No account, no stored report, no ranking promises.
- [Sample report](https://seofixkit.com/demo): Public sample report for a made-up 46-page React app: score breakdown, raw-vs-rendered evidence, fixes, AI fix prompts, repair queue and a rerun.
- [How it works](https://seofixkit.com/methodology): Proof standard, limits, and boundaries. No ranking or citation guarantees.
- [Pricing](https://seofixkit.com/pricing): Pricing: the free audit, the one-time Fix Pack per report, and the Pro and Agency Workspace plans, billed ${yearlyBillingOn(env) ? "monthly or yearly" : "monthly"}. Dodo checkout is the price source of truth.
- [Case study](https://seofixkit.com/proof): Case study: a before/after repair proof receipt, published with consent.
- [Small business SEO audit](https://seofixkit.com/small-business-seo-audit): Proof-backed SEO audit for small businesses. Check one page free, pay only when real fixes exist.
- [JavaScript SEO audit](https://seofixkit.com/rendered-vs-static-seo-audit): Renders pages in a real browser to compare raw HTML with the rendered DOM — guarding static-crawler false positives and showing AI crawler visibility for JavaScript-blind crawlers like GPTBot, ClaudeBot, PerplexityBot, and CCBot.
- [AI answer readiness](https://seofixkit.com/ai-answer-readiness): Proof-derived AI Answer Readiness from rendered content, schema, links, sitemap context, and optional llms.txt. Citation tracking across AI engines is a separate Pro and Agency Workspace feature.
- [Shopify SEO audit](https://seofixkit.com/shopify-seo-audit): SEO audit for Shopify stores, with problem counts from a ${SHOPIFY_AUDIT_SAMPLE.completed}-store sample of public Shopify stores audited on ${SHOPIFY_AUDIT_SAMPLE.auditDate}. Counts only; no store is named.
- [Support](https://seofixkit.com/support): Support and contact page.
- [For agencies](https://seofixkit.com/agencies): Finished SEO fixes for agencies: fixes written into each client's SEO plugin and rerun to prove them, plus white-label client reports, client sites, team seats and the lead-capture audit widget.
- [Security](https://seofixkit.com/security): Security and trust: sign-in, encrypted tokens, site verification, how we build and scan the code, compliance, incident response, a security questionnaire (CSV at /security/questionnaire.csv) and vulnerability reporting.
- [Accessibility](https://seofixkit.com/accessibility): Accessibility statement: WCAG 2.2 AA target, automated axe checks, known gaps and how to report a barrier.
- [Press kit](https://seofixkit.com/press): Press kit: description, facts, logos and contact.
- [AI prompts](https://seofixkit.com/ai-prompts): Example prompts for using SEO Fix Kit from Claude, ChatGPT and other MCP clients.
- [Agent skills](https://seofixkit.com/agent-skills): 21 free agent skills for Claude Code, Cursor, Codex and other agents (audit and fix, Search Console, keyword gap, AI answers, weekly check-in, daily SEO loop), with install steps. Index: ${origin}/.well-known/agent-skills/index.json.
- [Privacy policy](https://seofixkit.com/privacy): Privacy policy: what we collect, every processor, Google user data (Limited Use), retention and deletion.
- [Terms of service](https://seofixkit.com/terms): Terms of service, including plan renewal, cancellation and refunds.
- [Data processing agreement](https://seofixkit.com/dpa): Data processing agreement for agencies.
- [API reference](https://seofixkit.com/docs/api): API reference: every REST endpoint with parameters, curl examples and responses.
- [OpenAPI spec](https://seofixkit.com/openapi.json): OpenAPI 3.1 spec for the REST API. Official JavaScript (@seofixkit/sdk) and Python (seofixkit) clients are generated from it.
- [SEO issue library](https://seofixkit.com/issues): Issue library: what each audit check means, why it matters and how to fix it. Each page also has a .md version.
- [Every check we run](https://seofixkit.com/checks): Check catalogue: the full counted list of every check an audit runs, by area and severity (also /checks.json and /checks.md).
- [SEO myths](https://seofixkit.com/seo-myths): SEO myths we deliberately don't flag (keyword density, text-to-HTML ratio, toxic link scores, sitemap priority, llms.txt as a ranking factor), each with Google's documentation and what we check instead.
- [Status](https://seofixkit.com/status): Live service status, including each integration.
- [Help center](https://seofixkit.com/docs): Searchable help center and API docs.
- [Changelog](https://seofixkit.com/changelog): What shipped, newest first.
- [Blog](https://seofixkit.com/blog): Guides to technical SEO and AI search readiness.

## Help center
Each link below is the article's Markdown version (/docs/<slug>.md); the HTML page is /docs/<slug>. All articles in one file: ${origin}/llms-full.txt
${HELP_ARTICLES.map((article) => `- [${helpLinkName(article, env)}](https://seofixkit.com/docs/${article.slug}.md): ${article.summary}`).join("\n")}

## Comparisons
${COMPARISONS.map((item) => `- [SEO Fix Kit vs ${item.rival}](https://seofixkit.com/vs/${item.slug}): SEO Fix Kit vs ${item.rival}.`).join("\n")}
- [Best SEO tools for agencies](https://seofixkit.com/best-seo-tools-for-agencies): The best SEO tools for agencies, with who each suits, its starting price and where it beats SEO Fix Kit.

## Blog
${BLOG_POSTS.map((post) => `- [${post.title}](https://seofixkit.com/blog/${post.slug}): ${post.description}`).join("\n")}

## Integrations, glossary, templates and comparisons
- [Integrations](https://seofixkit.com/integrations): Every integration (Search Console, GA4, Bing Webmaster Tools, GitHub, WordPress, Shopify, Webflow, Slack, Teams, Jira, Linear, Asana, Google Ads, MCP, API) with setup steps.
- [SEO glossary](https://seofixkit.com/glossary): ${GLOSSARY.length} technical SEO and AI search terms, each with why it matters and how to fix it.
- [Free templates](https://seofixkit.com/templates): Free downloadable templates: audit report, client report, technical SEO checklist, robots.txt for AI crawlers, llms.txt starter, redirect map.
- [Compare SEO tools](https://seofixkit.com/vs): Honest comparisons with ${COMPARISONS.map((item) => item.rival).join(", ")}.

## Free tools
No account. Generators run in the browser and send nothing to SEO Fix Kit; live URL checks fetch the address you enter once and keep no copy.
- [Free SEO tools](https://seofixkit.com/tools): Index of the free SEO tools.
${FREE_TOOLS.map((tool) => `- [${tool.name}](https://seofixkit.com/tools/${tool.slug}): ${tool.description}`).join("\n")}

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
- Paid Fix Pack fulfillment includes a downloadable fix-files bundle (fix checklist, tracker CSV, per-page code, sitemap.xml, robots.txt changes, llms.txt, broken-link list, AI prompt), owner-approved repair proposals, status and delivery notes. ${FIX_PACK_RERUN_SENTENCE}
- Plan access activates from Dodo (or Shopify Billing) webhooks, not redirects.

Hosted-only differentiators vs free installable SEO agent skills:
- Free installable SEO agent skills are useful for quick, single-page checks and remain a good complement; SEO Fix Kit's hosted surfaces add the parts that need infrastructure and persistence.
- Hosted rendered crawl scope: self-serve audits up to 1,000 pages per queued audit, robots.txt and sitemap crawl inventory up to 50,000 discovered URLs, and staged large rendered crawl jobs for 50,000-page targets (early access; batches render gradually, never sold as completed 50K rendered validation).
- Persistent repair queue: proven issues stay tracked across saved reports with approval state, acceptance checks, status, and fixed-rerun proof receipts.
- Owner-approved implementation packs: private handoff documents with source proof and approval state for approved repair actions.
- Paid Fix Pack fulfillment: one proof-backed repair pass per report, with Dodo as the checkout and visible-price source of truth. ${FIX_PACK_RERUN_SENTENCE}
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

/** @param {string} origin */
export const homeMarkdown = (origin) => `# SEO Fix Kit

Proof-backed SEO audits, self-serve repair queue, private implementation packs, and approval-safe repair-agent workflow.

Request a secure email access link to run a rate-limited private audit. The paid Fix Pack is one proof-backed repair pass for one report. ${FIX_PACK_RERUN_SENTENCE} No ranking promise is made.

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
