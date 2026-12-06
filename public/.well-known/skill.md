# SEO Fix Kit

SEO Fix Kit is a private-beta SEO audit and paid Fix Pack workflow.

## Live Boundary

- Request access at https://seofixkit.com/.
- Public health surfaces are https://seofixkit.com/api/health and https://seofixkit.com/api/deep-health. Deep health reports safe readiness booleans only, not secrets, provider ids, checkout URLs, customer data, or table counts.
- Public proof pages: https://seofixkit.com/demo, https://seofixkit.com/check, https://seofixkit.com/methodology, https://seofixkit.com/pricing, https://seofixkit.com/proof, https://seofixkit.com/small-business-seo-audit, https://seofixkit.com/rendered-vs-static-seo-audit, https://seofixkit.com/ai-answer-readiness, https://seofixkit.com/shopify-seo-audit, https://seofixkit.com/support, and https://seofixkit.com/terms.
- Anyone can check one public page anonymously at https://seofixkit.com/check via POST https://seofixkit.com/api/public-check; results are ephemeral (no report or URL is stored; only short-lived anonymous rate-limit counters are kept) and rate-limited per network and per site.
- Use SEO Fix Kit only for sites you own or are authorized to audit.
- Private audits create proof-backed reports from rendered page evidence.
- Private reports include proof-derived AI Answer Readiness checks; imported Search Console rows rank those faults by traffic on the affected pages; this is not live AI-engine sampling.
- Private reports include draft-only growth briefs from verified gaps; this is not auto-publishing.
- Private reports can create repair queue items, approval-safe action records, private implementation packs after owner approval, and proof receipts after fixed rerun proof.
- Developer API issue/report responses include safe repair queue status only; approved implementation packs are fetched from `GET /v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md`; fixed repair proof receipts are fetched from `GET /v1/audits/{audit_id}/repair-actions/{action_id}/proof.md`; proposed change text stays private to owner report surfaces.
- The paid Fix Pack shows the Dodo checkout price before payment.
- Fix Pack service is one proof-backed repair pass plus one rerun after fixes.
- Paid Repair Agent and Growth Add-On package copy is roadmap until the required integrations, billing, and proof gates are live.
- Implementation packs are private handoff documents. SEO Fix Kit never merges code; GitHub fix pull requests and previewed CMS changes (WordPress, Shopify, Webflow) happen only when the owner asks.
- Pro and Agency Workspace track AI visibility: share of voice, citations and gaps across ChatGPT, Claude, Perplexity and Gemini.
- SEO Fix Kit does not guarantee rankings, traffic, indexing, or revenue.
- For support or security reports, email support@seofixkit.com.

## Hosted-Only Differentiators vs Free Installable SEO Agent Skills

Free installable SEO agent skills are useful for quick, single-page checks and remain a good complement. SEO Fix Kit's hosted surfaces add the parts that need infrastructure and persistence:

- Hosted rendered crawl scope: self-serve audits up to 1,000 pages per queued audit, robots.txt and sitemap crawl inventory up to 50,000 discovered URLs, and staged large rendered crawl jobs for 50,000-page targets (early access; batches render gradually, never sold as completed 50K rendered validation).
- Persistent repair queue: proven issues stay tracked across saved reports with approval state, acceptance checks, status, and fixed-rerun proof receipts.
- Owner-approved implementation packs: private handoff documents with source proof and approval state for approved repair actions.
- Paid Fix Pack fulfillment: one proof-backed repair pass per report plus one rerun after fixes, with Dodo as the checkout and visible-price source of truth.
- Why not just use a free AI SEO agent skill? The plain answer is on the methodology page: https://seofixkit.com/methodology. The same boundaries apply to both: no ranking or citation guarantees.

## Agent Action Catalog

- Public context for agents: https://seofixkit.com/llms.txt, https://seofixkit.com/.well-known/skill.md, https://seofixkit.com/demo, https://seofixkit.com/check, https://seofixkit.com/methodology, https://seofixkit.com/pricing, https://seofixkit.com/proof, https://seofixkit.com/small-business-seo-audit, https://seofixkit.com/rendered-vs-static-seo-audit, https://seofixkit.com/ai-answer-readiness, https://seofixkit.com/shopify-seo-audit, https://seofixkit.com/support, and https://seofixkit.com/terms.
- Owner setup starts inside the private beta workspace. Anonymous one-page checks are live at https://seofixkit.com/check. Signing in with an email link unlocks multi-page audits and saved reports on sites you verify; anonymous multi-page audits and unauthenticated repair actions are not available.
- Self-serve API setup is owner-scoped at `GET /api/developer`; API keys are created from `POST /api/developer/tokens`; lifecycle webhooks are created from `POST /api/developer/webhooks`.
- Bearer-token API actions live today: `POST /v1/page-check`, `POST /v1/audits`, `GET /v1/audits/{audit_id}`, `GET /v1/audits/{audit_id}/issues`, `GET /v1/audits/{audit_id}/report`, `GET /v1/audits/{audit_id}/repair-queue`, `PATCH /v1/audits/{audit_id}/repair-queue`, `POST /v1/audits/{audit_id}/repair-actions`, `PATCH /v1/audits/{audit_id}/repair-actions/{action_id}`, `GET /v1/audits/{audit_id}/repair-actions/{action_id}/implementation.md`, `GET /v1/audits/{audit_id}/repair-actions/{action_id}/proof.md`, `GET /v1/projects`, `POST /v1/projects`, `POST /v1/projects/bulk`, `POST /v1/large-crawls`, `GET /v1/large-crawls/{large_crawl_id}`, and `POST`/`DELETE /v1/webhooks`. These are the core routes; every route, including AI visibility, keyword research, rank history and Looker, is in the OpenAPI spec at https://seofixkit.com/openapi.json.
- Webhook events live today: `audit.completed`, `audit.failed`, `page.critical_change`, `lead.created`, `rank.dropped`, `repair_action.drafted`, `repair_action.approved`, `repair_action.applied`, `repair_action.fixed`, `repair_action.regressed`, `repair_action.client_approved`, `repair_action.client_rejected`, `traffic.dropped`, `site.expiring`, `ai_visibility.citation_lost`, `crawlers.silent`, `connection.broken`, `large_crawl.created`, `large_crawl.ready_to_merge`, `comment.mentioned`.
- Worker-only large-crawl batch claim/process/proof endpoints require `x-seofixkit-worker-token`; normal bearer API keys cannot lease or submit rendered proof.
- MCP server: https://seofixkit.com/mcp (streamable HTTP). Add it with `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`; the client signs in with OAuth in the browser, or send an API key as `Authorization: Bearer`. Tools: `page_check`, `check_draft`, `ask_audit`, `start_audit`, `list_audits`, `get_audit`, `get_audit_issues`, `get_audit_report`, `list_sites`, `get_site_settings`, `update_site_settings`, `list_site_notes`, `add_site_note`, `delete_site_note`; read-only Search Console and Bing Webmaster tools on the customer's own connected property: `gsc_list_properties`, `gsc_opportunities`, `gsc_comparison_queries`, `gsc_question_queries`, `gsc_query`, `gsc_inspect_url`, `gsc_list_sitemaps`, `bing_list_sites`, `bing_queries`, `bing_pages`, `bing_traffic`, `bing_crawl_issues`, `bing_inspect_url`, `bing_list_sitemaps`, `bing_ai_citations`; sitemap and URL submission when the owner allows it: `gsc_submit_sitemap`, `bing_submit_sitemap`, `bing_submit_urls`; Google results and research: `serp_insights`, `serp_settings`, `set_rank_devices`, `import_rank_history`, `get_keyword_trends`, `keyword_research`, `backlink_history` (`keyword_research` and `backlink_history` use one paid lookup per new keyword or domain); AI answers: `get_ai_visibility`, `get_ai_visibility_trend`, `ai_visibility_explore`, `get_ai_crawlers`, `get_ai_referrals`; links and posts: `domain_links`, `link_opportunities`, `record_outreach`, `create_post_stack`, `list_post_stacks`, `record_post`, `check_posts`; paid ads: `get_paid_ads_audit`, `write_ad_copy`, `apply_ads_changes`, `publish_ad_draft` (apply and publish only after the owner says so). Skill: `npx skills add seofixkit.com`. Without a paid plan, checks and audit results are a teaser: score and problem counts by area and severity, without the evidence or fixes.
- SEO Fix Kit opens GitHub pull requests and applies previewed CMS changes (WordPress, Shopify, Webflow) with undo only when the owner asks; it never merges code. Agents must not claim it changes a site on its own, logs into provider admin settings, runs anonymous multi-page audits, or exposes unauthenticated agent actions. The only anonymous surface is the single-page proof check at https://seofixkit.com/check.
