import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import {
  apiContentDraftHistory,
  apiCreateContentBrief,
  apiSaveContentDraft,
  apiScoreContentDraft
} from "./content-score.js";
import { apiGetRankDepth, apiSaveRankDepth } from "./rank-depth.js";
import { AI_VISIBILITY_SEARCH_IDEA_NOTE } from "../../shared/subprocessors.js";
import { z } from "zod";
import { VERSION } from "../../shared/audit-engine.js";
import { PROMPT_LIBRARY } from "../../shared/mcp-prompts.js";
import {
  apiCreateAudit,
  apiGetAudit,
  apiGetAuditIssues,
  apiGetAuditReport,
  apiCompareAudits,
  apiGetPaidAds,
  apiWriteAdCopy,
  apiApplyAdsChanges,
  apiPublishAdDraft,
  apiLinkProfile,
  apiListAudits,
  apiCreateProject,
  apiGetUsage,
  apiListProjects,
  apiPageCheck,
  apiAskAudit
} from "./developer-api.js";
import { apiDraftCheck } from "./content-score.js";
import {
  draftReportReviewReplies,
  getReportReviewThemes,
  getReportReviewWatch,
  getReportReviews,
  postReportReviewReply,
  runReportReviewThemes
} from "./review-replies.js";
import { createReportGbpPost } from "./gbp-posts.js";
import { getReportReviewRequests, sendReportReviewRequests } from "./review-requests.js";
import { getReportReviewSources, putReportReviewSource, replyReportSourceReview } from "./review-sources.js";
import { applyReportGbpEdit, getReportGbpEdits, previewReportGbpEdit, undoReportGbpEdit } from "./gbp-edits.js";
import { getGbpPerformance, getLocalGrid } from "./local-report.js";
import { checkAmazonSearch, getAmazonSearch, saveAmazonSearch } from "./amazon-search.js";
import { apiGetLinkOpportunities, apiSaveOutreach } from "./link-opportunities.js";
import { apiGetDataAssets } from "./data-assets.js";
import {
  apiAddToDoNotContact,
  apiCheckDoNotContact,
  apiGetDoNotContact,
  apiRemoveFromDoNotContact
} from "./do-not-contact.js";
import { apiPostStacks } from "./post-stack.js";
import { socialLeads } from "./social-leads.js";
import { CHANNEL_IDS, POST_STATUSES, PUBLISHABLE_CHANNELS } from "../../shared/post-stack.js";
import { apiRankDevices } from "./rank-devices.js";
import { apiRankKeywords } from "./rank-keywords.js";
import { apiContentInventory } from "./content-inventory.js";
import { apiGetKeywordTrends } from "./keyword-trends.js";
import { apiGetSerpInsights, apiGetTagRules, apiSaveSerpSettings } from "./serp-insights.js";
import {
  apiBacklinkDepth,
  apiCompetitorAds,
  apiFindCompetitors,
  apiKeywordGap,
  apiKeywordMetrics,
  apiKeywordResearch,
  apiSerpResults
} from "./research.js";
import { apiGetCompetitorPlaybook, apiUploadCompetitorPlaybook } from "./competitor-playbook.js";
import { apiRankImport } from "./rank-import.js";
import { apiGetAiCrawlers, apiGetAiReferrals } from "./ai-traffic-api.js";
import { apiGetClarity } from "./clarity.js";
import {
  apiDeleteAiSearchPerformance,
  apiGetAiSearchPerformance,
  apiPostAiSearchPerformance
} from "./ai-search-performance.js";
import { apiGetAgentDesk } from "./agent-desk.js";
import {
  createAiVisibilitySite,
  deleteAiVisibilitySite,
  runAiVisibilitySiteNow,
  exploreAiVisibility,
  getAiVisibility,
  getAiVisibilityIdeas,
  getAiFollowUps,
  trackAiFollowUp,
  getAiVisibilitySite,
  getAiVisibilityTopics,
  getAiVisibilityConsensus,
  getAiVisibilitySentiment,
  getAiVisibilityCitedSources,
  getAiPromptVolumes,
  getAiVisibilityTrend,
  lookupAiMentions,
  updateAiVisibilitySite
} from "./ai-visibility.js";
import { apiRemoveSite, apiVerifySite } from "./access.js";
import { apiGetSiteNotes, apiPostSiteNote, apiRemoveSiteNote } from "./site-notes.js";
import { apiGetAiFixVerdicts } from "./ai-fix-verdict.js";
import { apiGetSiteSettings, apiUpdateSiteSettings } from "./site-settings.js";
import { apiGetLinkAlerts, apiUpdateLinkAlerts } from "./email-preferences.js";
import { applyCmsFixes, getCmsFixes, previewCmsFixes, rollbackCmsFix, verifyCmsFix } from "./cms-fixes.js";
import { apiListRedirects, apiPreviewRedirect, apiSetRedirect, apiTraceRedirect } from "./redirects.js";
import { getPowerLinks } from "./power-links.js";
import { OUTREACH_STATUSES } from "../../shared/link-opportunities.js";
import { ENGINE_KEYS } from "../../shared/ai-visibility.js";
import { json } from "../lib/http.js";
import { apiAccessResponse, apiAccessStatus } from "../lib/auth.js";
import { READ_ONLY_KEY_NOTE, READ_ONLY_KEY_VARIANTS, readOnlyKeyKeepsTool } from "../../shared/read-only-keys.js";
import { CMS_READ_TOOLS, CMS_WRITE_TOOLS } from "../../shared/cms-scopes.js";
import { MCP_TOOL_HEADER } from "../lib/product-events.js";
import { mcpInnerRequests } from "../lib/api-key-caps.js";
import { withCoverage } from "../lib/answer-coverage.js";
import { registerAgencyTools } from "./mcp-agency.js";
import { SOCIAL_LEAD_TOOLS, keepsTool, selectedToolsets } from "../lib/mcp-toolsets.js";
import { SOCIAL_LEADS_ENABLED } from "../../shared/feature-switches.js";
import { mcpUnauthorized } from "./mcp-oauth.js";
import { sitemapScopeReady } from "../lib/google.js";
import {
  GSC_DIMENSIONS,
  GSC_FILTER_DIMENSIONS,
  GSC_FILTER_LIST_DIMENSIONS,
  GSC_SCOPES,
  GSC_SEARCH_TYPES,
  GSC_MAX_INSPECT,
  GSC_MAX_ROWS,
  GSC_PERIODS,
  GSC_QUERY_PERIODS,
  apiGscInspect,
  apiGscIntent,
  apiGscOpportunities,
  apiGscProperties,
  apiGscQuery,
  apiGscSitemaps,
  apiGscSubmitSitemap
} from "./search-console-api.js";
import {
  BING_API_LIMITS,
  BING_PERIODS,
  apiBingAiCitations,
  apiBingCrawlIssues,
  apiBingPages,
  apiBingQueries,
  apiBingSitemaps,
  apiBingSites,
  apiBingSubmitSitemap,
  apiBingSubmitUrls,
  apiBingTraffic,
  apiBingUrlInfo
} from "./bing-api.js";

export const MCP_INSTRUCTIONS = `SEO Fix Kit: real-browser SEO audits with fixes, plus the user's own Google Search Console data (read-only).

Toolsets: connect to /mcp?toolsets=core for audits, fixes and sites only (about 25 tools). Add search_console, rankings, content, links, ai, local, ads or agency, comma separated, for more. With no toolsets parameter every tool is listed; tools named below that are missing were left out by the connection's toolsets.

Search Console: call gsc_list_properties first and match the repo's production domain (prefer sc-domain: properties). Properties with kind platform are the user's verified Instagram, TikTok, X or YouTube accounts; pass their siteUrl to gsc_query for how the account itself shows in Google Search. If nothing is connected, give the user the connect_url from the error; it takes 30 seconds, read-only, no Google Cloud setup.
- gsc_opportunities runs every workflow below in one call: striking-distance pages (positions 5-20), CTR leaks against position floors, breakout and AI fan-out queries, cannibalization, comparison (vs/alternatives) searches, unanswered question searches, vanished pages, unindexed pages and sitemap errors.
- gsc_comparison_queries and gsc_question_queries pull just those two buyer-intent cuts.
- Bing: bing_list_sites, bing_queries, bing_pages, bing_traffic, bing_crawl_issues, bing_inspect_url, bing_ai_citations, bing_submit_urls, bing_list_sitemaps and bing_submit_sitemap read and act on the user's connected Bing Webmaster Tools the same way; gsc_submit_sitemap submits a sitemap to Google when the service has it switched on and the user allowed it.
- For custom cuts use gsc_query (scope generativeAi for AI Overviews + AI Mode only, dimensions query/page/date/country/device/searchAppearance/brandedClassification, filters incl. branded vs non-branded, filterLists for several countries or devices, period 24h (hourly)/7d/28d/90d/12m/16m or startDate/endDate, filters, up to 5000 rows, paginate with next_offset), gsc_inspect_url (up to 25 URLs) and gsc_list_sitemaps.
Map every URL to its file in the codebase before editing, use exact numbers and queries from the results, and never commit raw query dumps to a public repo.

Coverage: data answers carry a coverage block (sources used, date range, rows returned and whether the row cap was hit, sampling, and connected sources that are missing or need reconnecting). When you report numbers from an answer, quote its coverage.note alongside them, and say plainly when a source it lists as missing would change the picture.

Audits: page_check for one URL; start_audit then get_audit until complete, then get_audit_issues or get_audit_report for every problem with evidence and the fix; compare_reports shows what changed between two kept reports of a site. Without a paid plan results are a preview with an upgrade_url. ask_audit answers a question about one saved report; check_draft scores a draft before it is published.

Sites: list_sites, get_usage (key units and data allowance left), add_site and verify_site (new sites need verifying before audits), remove_site (stops its scheduled work; confirm the domain with the owner first), get_site_settings and update_site_settings; list_site_notes, add_site_note and delete_site_note for chart notes.
AI answers: get_ai_visibility, get_ai_visibility_trend, get_ai_visibility_ideas, get_ai_follow_up_questions and track_ai_follow_up_question (questions AI engines suggest next; tracking one adds it to the site's questions), get_ai_visibility_topics, get_ai_sentiment, track_ai_visibility and update_ai_visibility (set up what is tracked, including daily checks and local mode), untrack_ai_visibility (deletes the history; confirm first), run_ai_visibility (checks a site now, once per 24 hours), ai_visibility_explore (shows the cost first; pass confirm only after the user agrees), ai_prompt_volumes (AI search demand for questions), ai_mentions_lookup (any brand or domain in AI answers; shows the cost first), get_ai_crawlers, get_ai_referrals and get_clarity_insights (Microsoft Clarity AI-referred sessions and pages that frustrate visitors).
Google results and research: serp_insights, serp_settings, tag_keywords, list_tag_rules, set_tag_rule, serp_results, get_rank_positions, set_daily_rank_checks, set_rank_devices, import_rank_history, get_keyword_trends, keyword_research, keyword_metrics, keyword_gap, find_competitors, competitor_playbook, backlink_history, backlink_report and bulk_domains. Amazon: get_amazon_search, set_amazon_search and check_amazon_search (where the store's products show in Amazon search, organic and sponsored, and the brands on page 1). Fixes in the site's CMS: get_cms_fixes, get_cms_fix_preview, apply_cms_fixes (only after the owner approves the preview), verify_cms_fix and rollback_cms_fix. get_power_links suggests internal links from the most-linked pages to pages ranking 5 to 15, with ops for the same preview and apply. Redirects: get_redirect_trace (one URL's hops), list_redirects (the crawl's redirects, chains and a migration map), get_redirect_preview and set_redirect (only after the owner approves the preview). Tools that reach the data provider (each description says when) use one paid lookup per new keyword or domain from the plan's monthly data allowance; repeats within a month are free.
Content: content_brief writes a brief with an outline, and get_content_score scores a draft against it. get_agent_desk shows the questions AI agents asked the site.
Links: domain_links, link_opportunities, get_data_asset_ideas (original data pages that earn links), record_outreach and do_not_contact (check it before drafting outreach); create_post_stack, list_post_stacks, record_post and check_posts for posts on the user's own channels${SOCIAL_LEADS_ENABLED ? "; list_social_leads, find_social_leads, add_social_lead, update_social_lead and set_social_lead_settings for people on Reddit and X asking for SEO help (drafts only: never post them for the user)" : ""}.
Paid ads: get_paid_ads_audit, competitor_ads, write_ad_copy, apply_ads_changes and publish_ad_draft. Never apply or publish without the user's go-ahead.
Agency (Agency Workspace): list_clients, compare_clients, update_client, get_client_log, add_work_log, set_client_report, share_report, get_client_summary, draft_client_summary, publish_client_summary (show the text first; confirm only after the user approves; send emails it), send_client_report (confirm), find_leads, start_prospects, list_prospects, create_proposal, list_proposals, revoke_proposal, list_portal_users, invite_portal_user (confirm), remove_portal_user, create_intake_link and revoke_share.
Local: get_local_grid (Maps rank grid, share of voice, review velocity, Business Profile performance), get_reviews, draft_review_replies, get_review_topics, run_review_topics, post_review_reply, schedule_gbp_post, get_gbp_edit_preview, apply_gbp_edit, undo_gbp_edit, get_review_requests, send_review_requests and set_review_source. Show the owner every reply, post, profile edit and review request batch and get their go-ahead before posting, applying or sending.`;

const siteParam = z
  .string()
  .optional()
  .describe(
    'Search Console property (like "sc-domain:example.com" or "https://example.com/") or just the domain. Optional when only one property is connected.'
  );

const auditId = z.string().describe("The audit_id that start_audit or list_audits returned");

function forwardedRequest(request, path, { method = "GET", body } = {}) {
  const headers = new Headers();
  for (const name of ["authorization", "cf-connecting-ip"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (body !== undefined) headers.set("content-type", "application/json");
  headers.set(MCP_TOOL_HEADER, "1");
  const forwarded = new Request(new URL(path, request.url), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  mcpInnerRequests.add(forwarded);
  return forwarded;
}

const ERROR_CODES = {
  400: "invalid_request",
  401: "unauthorized",
  402: "plan_required",
  403: "forbidden",
  404: "not_found",
  409: "conflict",
  413: "too_large",
  422: "invalid_request",
  429: "rate_limited"
};

function errorResult(response, parsed = {}) {
  const status = response.status;
  const body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  const retryAfter = Number(response.headers.get("retry-after"));
  return {
    ...body,
    error:
      typeof body.error === "string" && body.error
        ? body.error
        : body.message || `Request failed with status ${status}.`,
    status,
    code:
      typeof body.code === "string" && body.code
        ? body.code
        : ERROR_CODES[status] || (status >= 500 ? "server_error" : "request_failed"),
    retryable: status === 429 || status >= 500,
    ...(Number.isFinite(retryAfter) && retryAfter > 0 ? { retry_after_seconds: retryAfter } : {})
  };
}

async function toolResult(response, cover = async (body) => body) {
  const parsed = await response.json().catch(() => ({}));
  const result = response.ok ? await cover(parsed).catch(() => parsed) : errorResult(response, parsed);
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: !response.ok || Boolean(result?.error)
  };
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const READ_ONLY_WEB = { ...READ_ONLY, openWorldHint: true };

/** @param {string} name @param {any} config */
function readOnlyVariant(name, config) {
  const variant = READ_ONLY_KEY_VARIANTS[/** @type {keyof typeof READ_ONLY_KEY_VARIANTS} */ (name)];
  if (!variant) return config;
  let inputSchema = config.inputSchema.omit(Object.fromEntries(variant.drop.map((key) => [key, true])));
  if ("action" in variant)
    inputSchema = inputSchema.extend({ action: z.enum(variant.action).describe(variant.action.join(" or ")) });
  return {
    ...config,
    title: variant.title,
    annotations: { ...config.annotations, title: variant.title, ...READ_ONLY },
    description: `${config.description} This key is read-only, so this tool only reads: ${variant.drop.join(", ")} ${"action" in variant ? `and actions other than ${variant.action.join(" and ")} are` : "are"} not accepted.`,
    inputSchema: inputSchema.strict()
  };
}

function createServer(request, env, ctx, readOnly = false, cms = { read: true, write: true }) {
  const server = new McpServer(
    { name: "seofixkit", title: "SEO Fix Kit", version: VERSION },
    { instructions: readOnly ? `${READ_ONLY_KEY_NOTE}\n\n${MCP_INSTRUCTIONS}` : MCP_INSTRUCTIONS }
  );
  if (readOnly) {
    const register = server.registerTool.bind(server);
    server.registerTool = (name, config, run) =>
      readOnlyKeyKeepsTool(name, config) ? register(name, readOnlyVariant(name, config), run) : undefined;
  }
  if (!cms.read || !cms.write) {
    const register = server.registerTool.bind(server);
    server.registerTool = (name, config, run) =>
      (!cms.write && CMS_WRITE_TOOLS.has(name)) || (!cms.read && CMS_READ_TOOLS.has(name))
        ? undefined
        : register(name, config, run);
  }
  if (!SOCIAL_LEADS_ENABLED) {
    const register = server.registerTool.bind(server);
    server.registerTool = (name, config, run) =>
      SOCIAL_LEAD_TOOLS.includes(name) ? undefined : register(name, config, run);
  }
  const toolsets = selectedToolsets(new URL(request.url).searchParams.get("toolsets"));
  if (toolsets) {
    const register = server.registerTool.bind(server);
    server.registerTool = (name, config, run) => (keepsTool(toolsets, name) ? register(name, config, run) : undefined);
  }
  const cover = (path, options) => (body) => withCoverage(env, request, path, body, options?.method || "GET");
  const call = (path, handler, options) =>
    handler(forwardedRequest(request, path, options), env, ctx).then((response) =>
      toolResult(response, cover(path, options))
    );
  const callWith = (path, handler, params, options) =>
    handler(forwardedRequest(request, path, options), env, params, ctx).then((response) =>
      toolResult(response, cover(path, options))
    );
  const cmsPath = (auditId, rest = "") => `/v1/audits/${encodeURIComponent(auditId)}/cms-fixes${rest}`;
  const fixOp = z.object({
    pageUrl: z.string().max(2048).describe("The page to change, from a candidate"),
    key: z.string().max(2100).describe("The field to change, from a candidate, like title"),
    value: z.string().max(20000).nullable().describe("The new value, from a candidate or edited by the owner"),
    issueIds: z.array(z.string().max(160)).max(50).optional().describe("The issue ids the candidate fixes")
  });

  server.registerTool(
    "page_check",
    {
      title: "Check one page",
      annotations: { title: "Check one page", ...READ_ONLY_WEB },
      description:
        "Check one public page in a real browser and return its SEO score and problems. Without a paid plan the problems are summarized by area and severity; on a paid plan you get the top problems with evidence, the fix, the markup to add (proposedMarkup) and a fixPrompt that says where to change it in the site's framework and how to verify it. Use it when the user asks about a single page and doesn't need a full site audit, and call it again on the same URL after the fix is deployed to confirm each problem is gone.",
      inputSchema: z.object({ url: z.string().describe("Public page URL, like https://example.com/about") })
    },
    ({ url }) => call("/v1/page-check", apiPageCheck, { method: "POST", body: { url } })
  );

  server.registerTool(
    "check_draft",
    {
      title: "Check a draft before publishing",
      annotations: {
        title: "Check a draft before publishing",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Check an unpublished draft (HTML) for word count, headings, title width in pixels and where the target search term appears. Pass up to 5 competing page URLs to also score it against them and get the missing terms and sections. Use it before publishing a post or page. Returns the counts, the pixel width, where the term appears and, with competitors, a score and the missing terms. Paid plans only. Example: a draft blog post with keyword 'trail running shoes'.",
      inputSchema: z.object({
        html: z.string().describe("The draft body as HTML, with h2/h3 headings"),
        title: z.string().optional().describe("The planned title tag"),
        keyword: z.string().optional().describe("The search term the page should rank for"),
        competitor_urls: z.array(z.string()).max(5).optional().describe("Pages that rank for the term today")
      })
    },
    (input) => call("/v1/draft-check", apiDraftCheck, { method: "POST", body: input })
  );

  server.registerTool(
    "ask_audit",
    {
      title: "Ask a question about an audit",
      annotations: {
        title: "Ask a question about an audit",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description:
        "Answer a plain-language question about one audit (what to fix first, why a page scores low) from its findings only. Use it after get_audit says the audit is complete. Returns a short answer that names the findings it used. Paid plans only; each question uses a little of the monthly AI allowance. Example: 'Which three fixes would lift the score most?'",
      inputSchema: z.object({
        audit_id: z.string().describe("Audit id from list_audits or start_audit"),
        question: z.string().describe("The question, in plain words")
      })
    },
    ({ audit_id, question }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ask`, apiAskAudit, { method: "POST", body: { question } })
  );

  server.registerTool(
    "start_audit",
    {
      title: "Start a site audit",
      annotations: {
        title: "Start a site audit",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Start a multi-page audit of a site you verified in your SEO Fix Kit account. Needs an API key. Returns an audit_id; poll get_audit until status is complete, then read get_audit_issues or get_audit_report. Calling it again with the same settings while that audit is queued or running returns the same audit_id with deduped: true, so retrying after a timeout never starts or charges a second audit.",
      inputSchema: z.object({
        url: z.string().describe("Site URL to audit, like https://example.com/"),
        max_pages: z.number().int().min(1).optional().describe("Most pages to crawl; your plan's limit applies"),
        extraction_rules: z
          .array(z.string())
          .max(10)
          .optional()
          .describe(
            'Custom extraction rules, one per item, like "Price | .price", "Canonical | link[rel=canonical] @href" or "GA ID | /G-[A-Z0-9]+/". Results appear in the report\'s custom_extraction.'
          ),
        crawl_settings: z
          .object({
            include: z.array(z.string()).max(20).optional().describe('Only crawl paths matching these, like "/blog/*"'),
            exclude: z.array(z.string()).max(20).optional().describe('Skip paths matching these, like "/tag/*"'),
            stripParams: z.enum(["none", "all", "listed"]).optional().describe("Drop URL parameters before crawling"),
            paramNames: z
              .array(z.string())
              .max(20)
              .optional()
              .describe('Parameters to drop when stripParams is "listed"'),
            userAgent: z
              .enum(["seofixkit", "googlebot-smartphone", "googlebot-desktop", "bingbot", "chrome"])
              .optional(),
            urlList: z.array(z.string()).max(500).optional().describe("Audit exactly these URLs on the site"),
            followLinks: z.boolean().optional().describe("With urlList, also follow their links")
          })
          .optional()
          .describe("Crawl scope and user agent. Staging passwords are only accepted on the web app and REST API.")
      })
    },
    ({ url, max_pages, extraction_rules, crawl_settings }) =>
      call("/v1/audits", apiCreateAudit, {
        method: "POST",
        body: {
          url,
          ...(max_pages ? { max_pages } : {}),
          ...(extraction_rules?.length ? { extraction_rules } : {}),
          ...(crawl_settings ? { crawl_settings } : {})
        }
      })
  );

  server.registerTool(
    "list_audits",
    {
      title: "List audits",
      annotations: { title: "List audits", ...READ_ONLY },
      description:
        "List your recent audits with their status. Needs an API key. Use it when you need an audit_id for the other tools. Example: 'show my last audits for example.com'.",
      inputSchema: z.object({})
    },
    () => call("/v1/audits", apiListAudits)
  );

  server.registerTool(
    "get_audit",
    {
      title: "Get audit status",
      annotations: { title: "Get audit status", ...READ_ONLY },
      description:
        "Get one audit's status. Use it to poll after start_audit until status is complete, then call get_audit_issues or get_audit_report. Returns status, progress, pages crawled and the score once done. Needs an API key. Example: audit_id from start_audit.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}`, apiGetAudit)
  );

  server.registerTool(
    "get_audit_issues",
    {
      title: "Get audit issues",
      annotations: { title: "Get audit issues", ...READ_ONLY },
      description:
        "Get a finished audit's problems, most important first, with evidence and fixes. Each issue has the code to apply (snippet), where to make the change in the site's framework (fix_location), a done-when check (acceptance) and a shell command that shows the fix in the served HTML (verify_command). Results come in pages: pass next_offset back as offset to read on, and filter by severity or page_url. Needs an API key. Without a paid plan it returns counts by area and severity, plus a link to unlock the details. Use it after get_audit says the audit is finished; after deploying fixes, rerun page_check on each fixed page to confirm. Example: 'what should I fix on example.com?'.",
      inputSchema: z.object({
        audit_id: auditId,
        severity: z
          .array(z.enum(["critical", "warning", "notice"]))
          .max(3)
          .optional()
          .describe('Only these severities, like ["critical"]'),
        page_url: z.string().max(2048).optional().describe("Only problems on this page URL"),
        limit: z.number().int().min(1).max(100).optional().describe("Problems per page, 25 if left out"),
        offset: z.number().int().min(0).optional().describe("next_offset from the previous page, 0 if left out")
      })
    },
    ({ audit_id, severity, page_url, limit = 25, offset = 0 }) => {
      const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (severity?.length) query.set("severity", severity.join(","));
      if (page_url) query.set("page_url", page_url);
      return call(`/v1/audits/${encodeURIComponent(audit_id)}/issues?${query}`, apiGetAuditIssues);
    }
  );

  server.registerTool(
    "get_audit_report",
    {
      title: "Get audit report",
      annotations: { title: "Get audit report", ...READ_ONLY },
      description:
        "Get a finished audit's full report: score, per-page scores, problems and repair plan. Needs an API key. Without a paid plan it returns the score and a locked summary, plus a link to unlock the details. Use it when you need every check and page, not just the issue list. Example: 'give me the full report for my last audit'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/report`, apiGetAuditReport)
  );

  server.registerTool(
    "compare_reports",
    {
      title: "Compare two kept reports",
      annotations: { title: "Compare two kept reports", ...READ_ONLY },
      description:
        "Compares two kept reports of the same site: what was fixed, what is new and how the score moved, with ignored issues left out. Call it with only audit_id to list the site's other kept reports, then again with with_id set to one of them. Needs a paid plan. Example: 'what changed on my site since the March audit?'.",
      inputSchema: z.object({
        audit_id: auditId,
        with_id: z
          .string()
          .optional()
          .describe("The other report's id, from the options this tool returned. Leave it out to list them.")
      })
    },
    ({ audit_id, with_id }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/compare${with_id ? `?with=${encodeURIComponent(with_id)}` : ""}`,
        apiCompareAudits
      )
  );

  server.registerTool(
    "get_paid_ads_audit",
    {
      title: "Get paid ads audit",
      annotations: { title: "Get paid ads audit", ...READ_ONLY },
      description:
        "Get a finished audit's paid ads checks and ready-to-use fixes: ad tags and consent mode found on the site, whether redirects keep gclid/msclkid/fbclid and UTM tags, whether robots.txt blocks AdsBot-Google, landing page calls to action, a keyword plan (non-brand searches you already rank top 3 for, and buyer-intent keywords worth bidding on with top-of-page bids), a negative keyword list to paste into Google Ads or Microsoft Advertising, and a responsive search ad draft (15 headlines, 4 descriptions, Google Ads Editor CSV). When the customer connected Google Ads on Sites, paidAds.account adds the account audit for the last 30 days: spend on search terms that never convert, negative keywords mined from them (with an Ads Editor CSV), paid searches the site already ranks top 3 for organically, low Quality Score keywords and their weakest part, budget- and rank-limited campaigns, broad match on manual bidding, weak or disapproved ads, and broken conversion tracking. When the customer connected Microsoft Advertising, paidAds.microsoftAccount has the same audit for that account. When the customer pasted an OpenAI Ads key, paidAds.openaiAccount has their ChatGPT ads for the last 30 days: spend, impressions, clicks and CTR per campaign, campaigns spending with no clicks, low-CTR ads, active campaigns that showed nothing, and missing conversion tracking. Needs an API key; without a paid plan it returns counts only. Example: 'which search terms waste money in my Google Ads?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/paid-ads`, apiGetPaidAds)
  );

  server.registerTool(
    "write_ad_copy",
    {
      title: "Write Google Ads copy",
      annotations: {
        title: "Write Google Ads copy",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Write responsive search ads for a finished audit's site with AI: keywords grouped into up to 3 ad groups, each with 15 headlines (30 characters), 4 descriptions (90 characters) and display paths, plus a Google Ads Editor CSV. Uses only facts on the landing page plus Keyword Planner ideas or the keywords you pass; Search Console and Google Ads data are never sent to the AI. Use it when the user wants ads for the audited site, after get_paid_ads_audit. Returns the ad groups and the CSV text. Needs an API key and a paid plan; each call uses part of the plan's monthly AI and data allowance. Example: keywords ['emergency plumber', 'plumber near me'].",
      inputSchema: z.object({
        audit_id: auditId,
        landing_url: z
          .string()
          .optional()
          .describe("Audited page the ads should send people to; defaults to the audited URL"),
        keywords: z
          .array(z.string())
          .max(30)
          .optional()
          .describe("Keywords to write for; defaults to the audit's keyword plan")
      })
    },
    ({ audit_id, landing_url, keywords }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ad-copy`, apiWriteAdCopy, {
        method: "POST",
        body: { ...(landing_url ? { landing_url } : {}), ...(keywords?.length ? { keywords } : {}) }
      })
  );

  server.registerTool(
    "apply_ads_changes",
    {
      title: "Apply approved Google or Microsoft Ads changes",
      annotations: {
        title: "Apply approved Google or Microsoft Ads changes",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Apply changes that get_paid_ads_audit proposed in paidAds.account.changes (Google Ads), paidAds.microsoftAccount.changes (Microsoft Advertising; pass platform: microsoft) or paidAds.openaiAccount.changes (ChatGPT ads; pass platform: openai) to the customer's connected account. Change types: add_negative_keyword (to the campaigns that wasted money on it), pause_keyword (keywords with spend and clicks but no conversions, only proposed when the account tracks conversions) and raise_budget (budget-limited campaigns that convert at or below the account's cost per conversion, funded by the wasted spend the negatives stop; the id fixes the exact new amount) and pause_campaign (OpenAI Ads campaigns that spent with no clicks). Each change has a label to show the owner. Before calling, show the owner each change (keyword, match type, campaigns, the spend it would have saved) and get their explicit approval; pass only the change ids they approved and confirm: true. Changes already applied are skipped. Needs an API key and a paid plan. Example: 'add the suggested negative keywords to my account'.",
      inputSchema: z.object({
        audit_id: auditId,
        change_ids: z
          .array(z.string())
          .min(1)
          .max(50)
          .describe("Ids from paidAds.account.changes that the owner approved"),
        platform: z
          .enum(["google", "microsoft", "openai"])
          .optional()
          .describe(
            "google (default) for paidAds.account, microsoft for paidAds.microsoftAccount, openai for paidAds.openaiAccount"
          ),
        confirm: z.literal(true).describe("true only after the owner approved these exact changes")
      })
    },
    ({ audit_id, change_ids, platform, confirm }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ads-changes`, apiApplyAdsChanges, {
        method: "POST",
        body: { change_ids, confirm, ...(platform ? { platform } : {}) }
      })
  );

  server.registerTool(
    "get_cms_fixes",
    {
      title: "Fixes ready to apply in the site's CMS",
      annotations: { title: "Fixes ready to apply in the site's CMS", ...READ_ONLY },
      description:
        "For an audit: the site's connected CMSs (connections with id and provider), the fixes that can be written to them (candidates: pageUrl, key, value, issueIds) and the last 20 applied changes (applications with id, status, live check and rerun result: which issues are now fixed). Use it before get_cms_fix_preview, and after verify_cms_fix to read the rerun. Returns connections, candidates and applications. Needs an API key and a paid plan for this report. Example: 'what can you fix in my WordPress site?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => callWith(cmsPath(audit_id), getCmsFixes, { id: audit_id }, { method: "GET" })
  );

  server.registerTool(
    "get_cms_fix_preview",
    {
      title: "Preview CMS fixes without changing anything",
      annotations: {
        title: "Preview CMS fixes without changing anything",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Reads the current value of every field the fixes would change in the connected CMS and shows before and after, without writing anything. Send connection_id from get_cms_fixes and optionally ops (default: every candidate). Returns rows (page, field, before, after) and fixes the CMS can't take. Show the rows to the owner before apply_cms_fixes. Needs an API key and a paid plan. Example: 'show me what you'd change in Shopify'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        ops: z.array(fixOp).max(100).optional().describe("Fixes to preview; leave out for every candidate")
      })
    },
    ({ audit_id, connection_id, ops }) =>
      callWith(
        cmsPath(audit_id, "/preview"),
        previewCmsFixes,
        { id: audit_id },
        {
          method: "POST",
          body: { connectionId: connection_id, ...(ops ? { ops } : {}) }
        }
      )
  );

  server.registerTool(
    "apply_cms_fixes",
    {
      title: "Apply approved fixes in the site's CMS",
      annotations: {
        title: "Apply approved fixes in the site's CMS",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Writes up to 100 fixes to the connected CMS (WordPress, Shopify, Webflow, Ghost, Contentful, Sanity, Wix, HubSpot and others) and saves the old values so rollback_cms_fix can undo it. Before calling, show the owner the get_cms_fix_preview rows and get their explicit approval; pass only the ops they approved, each row's pageUrl, key and before value in expected_before so a field edited since is not overwritten, and confirm: true. publish also publishes draft-based CMSs. Returns the application with its id. Needs an API key and a paid plan. Example: 'apply the title fixes you showed me'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        ops: z.array(fixOp).min(1).max(100).describe("The fixes the owner approved"),
        expected_before: z
          .union([
            z
              .array(
                z.object({
                  pageUrl: z.string().max(2048).describe("The preview row's pageUrl"),
                  key: z.string().max(2100).describe("The preview row's key, like title"),
                  before: z.string().max(20000).nullable().describe("The preview row's before value")
                })
              )
              .max(100),
            z.record(z.string(), z.string().max(20000).nullable())
          ])
          .optional()
          .describe(
            "The before value of each preview row, as a list of { pageUrl, key, before }. When every op is on one page, an object of field key to before value (like { title: 'Old title' }) also works. The apply stops with a conflict if a field changed since, and is refused if a row names a field no op changes"
          ),
        publish: z.boolean().optional().describe("Also publish the changed entries in draft-based CMSs"),
        confirm: z.literal(true).describe("true only after the owner approved these exact fixes")
      })
    },
    ({ audit_id, connection_id, ops, expected_before, publish }) =>
      callWith(
        cmsPath(audit_id, "/apply"),
        applyCmsFixes,
        { id: audit_id },
        {
          method: "POST",
          body: {
            connectionId: connection_id,
            ops,
            ...(expected_before ? { expectedBefore: expected_before } : {}),
            ...(publish ? { publish } : {})
          }
        }
      )
  );

  server.registerTool(
    "verify_cms_fix",
    {
      title: "Check an applied CMS fix on the live site",
      annotations: { title: "Check an applied CMS fix on the live site", ...WRITE_WEB },
      description:
        "Fetches the live pages to confirm each applied change is visible, and starts a rerun audit; read the rerun result (which issues are now fixed) with get_cms_fixes once it finishes. Use it a few minutes after apply_cms_fixes, when caches have cleared. Returns the application with its live check and rerun status. Needs an API key and a paid plan. Example: 'did the fixes go live?'.",
      inputSchema: z.object({
        audit_id: auditId,
        application_id: z.string().max(64).describe("The application id from apply_cms_fixes or get_cms_fixes")
      })
    },
    ({ audit_id, application_id }) =>
      callWith(
        cmsPath(audit_id, `/${encodeURIComponent(application_id)}/verify`),
        verifyCmsFix,
        { id: audit_id, applicationId: application_id },
        { method: "POST", body: {} }
      )
  );

  server.registerTool(
    "rollback_cms_fix",
    {
      title: "Undo an applied CMS fix",
      annotations: {
        title: "Undo an applied CMS fix",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Restores the values saved before an applied change. Fields edited in the CMS since are left alone and listed, and the fixed issues go back to open. Ask the owner first unless they asked for the undo. Returns the application after rollback. Needs an API key and a paid plan. Example: 'undo the last change'.",
      inputSchema: z.object({
        audit_id: auditId,
        application_id: z.string().max(64).describe("The application id from apply_cms_fixes or get_cms_fixes")
      })
    },
    ({ audit_id, application_id }) =>
      callWith(
        cmsPath(audit_id, `/${encodeURIComponent(application_id)}/rollback`),
        rollbackCmsFix,
        { id: audit_id, applicationId: application_id },
        { method: "POST", body: {} }
      )
  );

  server.registerTool(
    "get_power_links",
    {
      title: "Internal links from power pages to almost-ranking pages",
      annotations: { title: "Internal links from power pages to almost-ranking pages", ...READ_ONLY_WEB },
      description:
        "Finds the site's power pages (most internal links in the audit's crawl, plus live backlinks where the report has them) and its almost pages (average Search Console position 5 to 15), and suggests a link from each power page to each almost page that it doesn't already link to. The anchor is the almost page's top non-brand search (by clicks, then impressions); the spot is a paragraph that mentions it, or one with related words, or the end of the content. Up to 3 per target and 20 per run, no self-links. Use it when the user asks how to push pages from page two to page one, which internal links to add, or where to link from. Returns suggestions (source, target, position, anchor, spot, and op ready for get_cms_fix_preview), powerPages, almostPages and skipped counts. Reads the saved report and fetches the power pages once; no paid data. Needs an API key and a paid plan for the report. Example: 'which internal links would help my almost-ranking pages?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) =>
      callWith(
        `/v1/audits/${encodeURIComponent(audit_id)}/power-links`,
        getPowerLinks,
        { id: audit_id },
        { method: "GET" }
      )
  );

  const redirectPath = (auditId, rest = "") => `/v1/audits/${encodeURIComponent(auditId)}/redirects${rest}`;

  server.registerTool(
    "get_redirect_trace",
    {
      title: "Trace one URL's redirects",
      annotations: { title: "Trace one URL's redirects", ...READ_ONLY_WEB },
      description:
        "Follows one public URL hop by hop, the way a crawler does, and reports every redirect: from, to, status code and whether it is permanent, then the final URL and its status. Names the problems it finds (loop, chain of 2 or more hops, 302 or 307 used for a move, HTTPS to HTTP, an inner page sent to the homepage, a final page that fails) with the fix for each. Use it when the user asks where a URL ends up or why a redirect misbehaves, and before set_redirect to check the old address. Returns hops, hopCount, finalUrl, status, loop, ok and problems. Stops after 10 hops; private addresses are refused. Needs an API key. Example: 'where does /old-pricing redirect to?'.",
      inputSchema: z.object({
        url: z.string().max(2048).describe("The full address to trace, like https://example.com/old-page")
      })
    },
    ({ url }) => call(`/v1/redirects/trace?${new URLSearchParams({ url })}`, apiTraceRedirect, { method: "GET" })
  );

  server.registerTool(
    "list_redirects",
    {
      title: "List a site's redirects from its audit",
      annotations: { title: "List a site's redirects from its audit", ...READ_ONLY },
      description:
        "Lists the redirects an audit's crawl found: crawled pages that redirect (with each hop and code), chains of 2 or more hops, 302 or 307 redirects, pages sent to the homepage, and internal links that go through a redirect (with how many links and up to 10 pages linking that way). With compare_audit_id (the new or staging site's audit) it adds the migration redirect map: old address, new address, confidence and why. Use it when the user asks which redirects their site has, which chains to fix, or what to redirect in a migration. Returns pages, chains, temporary, toHomepage, redirectedLinks, migration and counts, up to 500 rows each. Reads the saved crawl; nothing is fetched. Needs an API key. Example: 'list the redirect chains on my site'.",
      inputSchema: z.object({
        audit_id: auditId,
        compare_audit_id: z
          .string()
          .max(120)
          .optional()
          .describe("The new or staging site's audit id, to add the migration redirect map")
      })
    },
    ({ audit_id, compare_audit_id }) =>
      callWith(
        `${redirectPath(audit_id)}${compare_audit_id ? `?${new URLSearchParams({ compare: compare_audit_id })}` : ""}`,
        apiListRedirects,
        { id: audit_id },
        { method: "GET" }
      )
  );

  server.registerTool(
    "get_redirect_preview",
    {
      title: "Preview a redirect in the site's CMS",
      annotations: { title: "Preview a redirect in the site's CMS", ...READ_ONLY_WEB },
      description:
        "Shows what the connected CMS (WordPress, Shopify, HubSpot and others that store redirects) holds for one address now and what set_redirect would change: a row with pageUrl, key redirect, before (the current target, or null) and after, or the reason the CMS can't store it in unsupported. Writes nothing. Use it before set_redirect and show the owner the row. The target must be on the same site and not the page itself. Returns rows and unsupported. Needs an API key and a paid plan for the report. Example: 'redirect /old-pricing to /pricing'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        from: z.string().max(2048).describe("The old full address, like https://example.com/old-pricing"),
        to: z.string().max(2048).describe("Where it should go: a full address or a path on the same site")
      })
    },
    ({ audit_id, connection_id, from, to }) =>
      callWith(
        redirectPath(audit_id, "/preview"),
        apiPreviewRedirect,
        { id: audit_id },
        { method: "POST", body: { connectionId: connection_id, from, to } }
      )
  );

  server.registerTool(
    "set_redirect",
    {
      title: "Create or change a redirect in the site's CMS",
      annotations: {
        title: "Create or change a redirect in the site's CMS",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Creates or changes one redirect through the connected CMS and saves the old value so rollback_cms_fix can undo it. Before calling, run get_redirect_preview, show the owner the from, to and before values and get their explicit approval; then pass the preview row's before as expected_before (so a redirect changed since is not overwritten) and confirm: true. Use it when the owner asks to add or fix a redirect, such as collapsing a chain that get_redirect_trace or list_redirects found. Returns the application with its id; verify_cms_fix checks it went live. Needs an API key and a paid plan. Example: 'yes, redirect /old-pricing to /pricing'.",
      inputSchema: z.object({
        audit_id: auditId,
        connection_id: z.string().max(64).describe("A connection id from get_cms_fixes"),
        from: z.string().max(2048).describe("The old full address, as in the preview"),
        to: z.string().max(2048).describe("The new target, as in the preview"),
        expected_before: z
          .string()
          .max(2048)
          .nullable()
          .describe("The preview row's before value (null when there was no redirect)"),
        confirm: z.literal(true).describe("true only after the owner approved this exact redirect")
      })
    },
    ({ audit_id, connection_id, from, to, expected_before }) =>
      callWith(
        redirectPath(audit_id),
        apiSetRedirect,
        { id: audit_id },
        {
          method: "POST",
          body: { connectionId: connection_id, from, to, expectedBefore: expected_before }
        }
      )
  );

  const localPath = (auditId, rest) => `/v1/audits/${encodeURIComponent(auditId)}/${rest}`;

  server.registerTool(
    "get_reviews",
    {
      title: "Reviews waiting for a reply, and ratings on other sites",
      annotations: { title: "Reviews waiting for a reply, and ratings on other sites", ...READ_ONLY_WEB },
      description:
        "Reads the unanswered Google reviews on the site's Business Profile (id, stars, reviewer, comment, date; replyState rejected with rejectedReason when Google turned down an earlier reply, and waiting: replies Google is still checking) and the review alert setting (watch: off, alerts, or auto_positive for alerts plus auto replies to 4 and 5 stars) with the auto replies sent so far, plus otherSites: the Facebook, Tripadvisor and Trustpilot pages added for the site with their rating, review count, reviews a month and latest low-star reviews. Use it before draft_review_replies. Returns connected, reviews, watch, otherSites and facebookPages (Pages the owner can add with set_review_source). Needs an API key, a connected Google account and a paid plan. Example: 'which reviews still need a reply?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    async ({ audit_id }) => {
      const reviews = await call(localPath(audit_id, "reviews"), getReportReviews, { method: "GET" });
      const google = JSON.parse(reviews.content[0].text);
      if (reviews.isError && !google.ok) return reviews;
      const watch = await call(localPath(audit_id, "review-watch"), getReportReviewWatch, { method: "GET" });
      const others = await call(localPath(audit_id, "review-sources"), getReportReviewSources, { method: "GET" });
      const merged = {
        ...google,
        watch: JSON.parse(watch.content[0].text),
        ...(others.isError
          ? {}
          : {
              otherSites: JSON.parse(others.content[0].text).sources || [],
              facebookPages: JSON.parse(others.content[0].text).facebookPages || []
            })
      };
      return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }], isError: false };
    }
  );

  server.registerTool(
    "get_review_topics",
    {
      title: "What reviewers praise and complain about, against map-pack rivals",
      annotations: { title: "What reviewers praise and complain about, against map-pack rivals", ...READ_ONLY_WEB },
      description:
        "Returns the last review-theme run for the site, or null: for each theme (staff, speed, price, quality, communication, reliability, expertise, cleanliness, booking, location) the share of your recent Google reviews that mention it, praise it or complain about it, an example quote, and the average praise and complaint share for up to 3 Google Maps rivals from the rank grid, plus findings for complaints that come up far more than at rivals. stale is true after 7 days; run_review_topics reads the reviews again. Needs an API key and a paid plan. Example: 'what do customers complain about compared with the competition?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "review-themes"), getReportReviewThemes, { method: "GET" })
  );

  server.registerTool(
    "run_review_topics",
    {
      title: "Read the reviews again and sort them into themes",
      annotations: {
        title: "Read the reviews again and sort them into themes",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Reads up to 150 of the site's latest Google reviews and up to 40 for each of the top 3 Maps rivals, sorts them into themes and returns the same result as get_review_topics. Uses part of the plan's monthly AI and data allowance, so call it only when the owner asks or the last run is stale. Needs an API key, a connected Business Profile and a paid plan.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "review-themes"), runReportReviewThemes, { method: "POST", body: {} })
  );

  server.registerTool(
    "draft_review_replies",
    {
      title: "Draft replies to Google reviews",
      annotations: {
        title: "Draft replies to Google reviews",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Writes a short, specific reply for each review from get_reviews, in the owner's voice, without posting anything. Send up to 10 reviews. Returns replies (id and text). Show them to the owner, and let them edit, before post_review_reply. Needs an API key and a paid plan. Example: 'draft replies to the new reviews'.",
      inputSchema: z.object({
        audit_id: auditId,
        reviews: z
          .array(
            z.object({
              id: z.string().max(200).describe("The review id from get_reviews"),
              stars: z.number().int().min(1).max(5).optional(),
              reviewer: z.string().max(120).optional(),
              comment: z.string().max(4000).optional()
            })
          )
          .min(1)
          .max(10)
          .describe("Reviews from get_reviews")
      })
    },
    ({ audit_id, reviews }) =>
      call(localPath(audit_id, "review-drafts"), draftReportReviewReplies, { method: "POST", body: { reviews } })
  );

  server.registerTool(
    "post_review_reply",
    {
      title: "Post a reply to a Google, Facebook or Trustpilot review",
      annotations: {
        title: "Post a reply to a Google, Facebook or Trustpilot review",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Posts the owner's reply under one review, publicly. Google replies replace any reply already there; Facebook replies post as the Page's comment on the recommendation; Trustpilot replies need the owner to have signed in with Trustpilot in the app. Tripadvisor takes replies only on its own site. Before calling, show the owner the exact text and get their explicit approval; then pass confirm: true. Returns ok. Needs an API key and a paid plan (Pro or Agency Workspace for Facebook and Trustpilot). Example: 'post the reply to Sam's review'.",
      inputSchema: z.object({
        audit_id: auditId,
        review_id: z.string().max(200).describe("The review id from get_reviews (or otherSites[].reviews[].id)"),
        source: z
          .enum(["google", "facebook", "trustpilot"])
          .optional()
          .describe("Where the review is; google if left out"),
        comment: z.string().min(1).max(4000).describe("The reply the owner approved"),
        confirm: z.literal(true).describe("true only after the owner approved this exact reply")
      })
    },
    ({ audit_id, review_id, source, comment }) =>
      source && source !== "google"
        ? call(localPath(audit_id, "review-sources/reply"), replyReportSourceReview, {
            method: "POST",
            body: { source, reviewId: review_id, comment }
          })
        : call(localPath(audit_id, `reviews/${encodeURIComponent(review_id)}/reply`), postReportReviewReply, {
            method: "PUT",
            body: { comment }
          })
  );

  server.registerTool(
    "schedule_gbp_post",
    {
      title: "Publish or schedule a Google Business Profile post",
      annotations: {
        title: "Publish or schedule a Google Business Profile post",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Publishes an update, offer or event post on the site's Business Profile now, or at publish_at (up to a year ahead). Offers and events need a title, start_at and end_at as local times (YYYY-MM-DDTHH:MM); offers can carry a coupon code, a redeem link and terms. repeat (weekly or monthly) posts it again on that cadence until repeat_until or until the queued copy is cancelled; offer and event dates move with each copy. Google rejects phone numbers in the text. Before calling, show the owner the post and get their approval; then pass confirm: true. Returns the post with its status. Needs an API key and a paid plan. Example: 'post our Saturday open day as an event'.",
      inputSchema: z.object({
        audit_id: auditId,
        summary: z.string().min(1).max(1500).describe("The post text"),
        type: z.enum(["STANDARD", "OFFER", "EVENT"]).optional().describe("Update (default), offer or event"),
        title: z.string().max(58).optional().describe("Offer or event title"),
        start_at: z.string().max(16).optional().describe("Offer or event start, YYYY-MM-DDTHH:MM local time"),
        end_at: z.string().max(16).optional().describe("Offer or event end, YYYY-MM-DDTHH:MM local time"),
        coupon_code: z.string().max(58).optional(),
        redeem_url: z.string().max(2048).optional(),
        terms: z.string().max(5000).optional(),
        action: z.enum(["LEARN_MORE", "BOOK", "ORDER", "SHOP", "SIGN_UP", "CALL"]).optional(),
        action_url: z.string().max(2048).optional().describe("https:// page the button opens"),
        image_url: z.string().max(2048).optional().describe("https:// photo for the post"),
        publish_at: z.string().max(40).optional().describe("ISO time to publish; leave out to publish now"),
        repeat: z.enum(["weekly", "monthly"]).optional().describe("Post it again every week or month"),
        repeat_until: z
          .string()
          .max(10)
          .optional()
          .describe("Last day of the repeats, YYYY-MM-DD; leave out to repeat until cancelled"),
        confirm: z.literal(true).describe("true only after the owner approved this post")
      })
    },
    ({
      audit_id,
      start_at,
      end_at,
      coupon_code,
      redeem_url,
      action_url,
      image_url,
      publish_at,
      repeat_until,
      ...rest
    }) =>
      call(localPath(audit_id, "gbp-posts"), createReportGbpPost, {
        method: "POST",
        body: {
          summary: rest.summary,
          type: rest.type,
          title: rest.title,
          terms: rest.terms,
          action: rest.action,
          startAt: start_at,
          endAt: end_at,
          couponCode: coupon_code,
          redeemUrl: redeem_url,
          actionUrl: action_url,
          imageUrl: image_url,
          publishAt: publish_at,
          repeat: rest.repeat,
          repeatUntil: repeat_until
        }
      })
  );

  server.registerTool(
    "get_review_requests",
    {
      title: "Review requests sent to customers",
      annotations: { title: "Review requests sent to customers", ...READ_ONLY },
      description:
        "Shows the review request setup and results for the site: destinations (the review sites a request can open: Google, and any linked Facebook, Trustpilot or Tripadvisor page), the email and text templates, the connected Gmail or Outlook mailbox and Twilio number, totals (sent, queued, reminded, clicked, failed, opted out) and the last 30 requests. Use it before send_review_requests, to check a channel is connected. Needs an API key and Pro or Agency Workspace. Example: 'how many customers clicked our review link?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "review-requests"), getReportReviewRequests, { method: "GET" })
  );

  server.registerTool(
    "send_review_requests",
    {
      title: "Ask customers for a review by email or text",
      annotations: {
        title: "Ask customers for a review by email or text",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Sends each customer a request to review the business on Google, or on a linked Facebook Page, Trustpilot or Tripadvisor listing (see get_review_requests destinations), by email from the owner's connected Gmail or Outlook or by text through the owner's own Twilio, with one optional reminder. People who opted out or were asked in the last 90 days are skipped; messages that gate reviews, offer rewards or ask for 5 stars are refused. Use it after a job or sale is finished. Before calling, tell the owner how many customers will get it and by which channel, and get their approval; then pass confirm: true. Returns queued counts and the new totals. Needs an API key and Pro or Agency Workspace. Example: 'text today's customers for a review'.",
      inputSchema: z.object({
        audit_id: auditId,
        channel: z.enum(["email", "sms"]).describe("email from the owner's mailbox, or sms through their Twilio"),
        destination: z
          .enum(["google", "facebook", "trustpilot", "tripadvisor"])
          .optional()
          .describe("Which review site the link opens; the first of get_review_requests destinations if left out"),
        customers: z
          .array(
            z.object({
              name: z.string().max(120).optional(),
              email: z.string().max(254).optional(),
              phone: z.string().max(40).optional().describe("Mobile number with country code, like +14155550100")
            })
          )
          .min(1)
          .max(500)
          .describe("Customers to ask, each with a name and an email or mobile number"),
        remind_days: z
          .union([z.literal(0), z.literal(3), z.literal(5), z.literal(7), z.literal(10)])
          .optional()
          .describe("Days before one reminder to anyone who didn't open the link; 0 for none"),
        confirm: z.literal(true).describe("true only after the owner approved sending")
      })
    },
    ({ audit_id, channel, destination, customers, remind_days }) =>
      call(localPath(audit_id, "review-requests"), sendReportReviewRequests, {
        method: "POST",
        body: {
          channel,
          customers,
          ...(destination ? { destination } : {}),
          ...(remind_days === undefined ? {} : { remindDays: remind_days })
        }
      })
  );

  server.registerTool(
    "set_review_source",
    {
      title: "Add a Facebook, Tripadvisor or Trustpilot review page",
      annotations: {
        title: "Add a Facebook, Tripadvisor or Trustpilot review page",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Adds a review page on another site so its rating and new low-star reviews are checked daily and alert like Google ones. Use it when the owner wants reviews from Tripadvisor (url: the listing address), Trustpilot (url: the Trustpilot page, or leave out for the site's domain) or Facebook (page_id, after the owner signed in with Facebook in the app). Returns the sources list. Needs an API key and Pro or Agency Workspace. Example: 'watch our Tripadvisor page too'.",
      inputSchema: z.object({
        audit_id: auditId,
        source: z.enum(["facebook", "tripadvisor", "trustpilot"]).describe("Which review site"),
        url: z.string().max(2048).optional().describe("The Tripadvisor listing or Trustpilot page address"),
        page_id: z.string().max(40).optional().describe("For Facebook: a Page id from get_reviews facebookPages")
      })
    },
    ({ audit_id, source, url, page_id }) =>
      call(localPath(audit_id, "review-sources"), putReportReviewSource, {
        method: "PUT",
        body: { source, ...(url ? { url } : {}), ...(page_id ? { pageId: page_id } : {}) }
      })
  );

  const gbpEdit = z.object({
    field: z
      .enum([
        "description",
        "websiteUri",
        "regularHours",
        "specialHours",
        "attributes",
        "primaryCategory",
        "additionalCategories",
        "services",
        "links",
        "bookingLink"
      ])
      .describe("The profile field to change"),
    value: z
      .unknown()
      .describe(
        'description: text up to 750 characters without links; websiteUri: full URL; regularHours: { MONDAY: { open: "09:00", close: "17:00" } or { closed: true }, one key per day }; specialHours: [{ date: YYYY-MM-DD, closed: true } or { date, open, close }]; attributes: { attributeName: true, false or null to clear }; primaryCategory: categories/gcid:plumber; additionalCategories: the full list of up to 9 categories/gcid:... names (replaces the current list; the primary stays); services: list of service names; links: { whatsapp: phone with country code, sms: phone, menu: URL } with "" to remove (WhatsApp or text adds the Maps Message button); bookingLink: { type: APPOINTMENT, ONLINE_APPOINTMENT, DINING_RESERVATION, FOOD_ORDERING, FOOD_DELIVERY, FOOD_TAKEOUT or SHOP_ONLINE, uri: https URL }, saved as the preferred link'
      )
  });

  server.registerTool(
    "get_gbp_edit_preview",
    {
      title: "Preview a Business Profile edit",
      annotations: {
        title: "Preview a Business Profile edit",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Reads the site's Business Profile locations and shows, for each, the current value of the field and what it would become, without changing anything. Leave locations out for every location on the site. Returns listings, the recent edit log (with undo ids and Google's status) and rows (location, title, before, after, changed). Use it before apply_gbp_edit, and show the rows to the owner. Needs an API key and a paid plan. Example: 'set our Christmas hours to closed'.",
      inputSchema: z.object({
        audit_id: auditId,
        edit: gbpEdit.describe("The field to change and its new value"),
        locations: z.array(z.string().max(200)).max(200).optional().describe("Location names from the listings")
      })
    },
    async ({ audit_id, edit, locations }) => {
      const state = await call(localPath(audit_id, "gbp-edits"), getReportGbpEdits, { method: "GET" });
      if (state.isError) return state;
      const preview = await call(localPath(audit_id, "gbp-edits/preview"), previewReportGbpEdit, {
        method: "POST",
        body: { edit, ...(locations ? { locations } : {}) }
      });
      if (preview.isError) return preview;
      const merged = { ...JSON.parse(state.content[0].text), ...JSON.parse(preview.content[0].text) };
      return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }], isError: false };
    }
  );

  server.registerTool(
    "apply_gbp_edit",
    {
      title: "Apply an approved Business Profile edit",
      annotations: {
        title: "Apply an approved Business Profile edit",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Sends the edit to Google for each location and logs the old value so undo_gbp_edit can put it back. Before calling, show the owner the get_gbp_edit_preview rows and get their explicit approval; pass each row's before text in expected_before (location name to before) so a location edited since is skipped with status changed, and confirm: true. Google may review the change before it shows. Returns results with an id per location. Needs an API key and a paid plan. Example: 'apply the new hours to all three locations'.",
      inputSchema: z.object({
        audit_id: auditId,
        edit: gbpEdit.describe("The field to change and its new value"),
        locations: z.array(z.string().max(200)).max(200).optional().describe("The locations the owner approved"),
        expected_before: z
          .record(z.string(), z.string())
          .optional()
          .describe("Location name to the before text seen in the preview"),
        confirm: z.literal(true).describe("true only after the owner approved this exact edit")
      })
    },
    ({ audit_id, edit, locations, expected_before }) =>
      call(localPath(audit_id, "gbp-edits/apply"), applyReportGbpEdit, {
        method: "POST",
        body: {
          edit,
          ...(locations ? { locations } : {}),
          ...(expected_before ? { expectedBefore: expected_before } : {})
        }
      })
  );

  server.registerTool(
    "undo_gbp_edit",
    {
      title: "Undo a Business Profile edit",
      annotations: {
        title: "Undo a Business Profile edit",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Puts back the value saved before an applied Business Profile edit (a photo is deleted). Ask the owner first unless they asked for the undo. Returns undone. Needs an API key and a paid plan. Example: 'undo the description change'.",
      inputSchema: z.object({
        audit_id: auditId,
        edit_id: z.string().max(64).describe("The id from apply_gbp_edit or the edit log")
      })
    },
    ({ audit_id, edit_id }) =>
      call(localPath(audit_id, `gbp-edits/${encodeURIComponent(edit_id)}/undo`), undoReportGbpEdit, {
        method: "POST",
        body: {}
      })
  );

  server.registerTool(
    "get_local_grid",
    {
      title: "Google Maps rank grid and Business Profile performance",
      annotations: { title: "Google Maps rank grid and Business Profile performance", ...READ_ONLY },
      description:
        "From the audit: the Google Maps rank grid (per keyword, the rank at each point around the business, its summary and top rivals), share of local voice, the change since the last run, review velocity against rivals, and Business Profile performance (calls, direction requests, website clicks and views for 28 days against the 28 before, plus search terms). Returns grid, shareOfVoice, compare, reviewTrend and performance. Needs an API key and a paid plan. Example: 'where do we rank on the map?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    async ({ audit_id }) => {
      const grid = await call(localPath(audit_id, "local-grid"), getLocalGrid, { method: "GET" });
      if (grid.isError) return grid;
      const performance = await call(localPath(audit_id, "gbp-performance"), getGbpPerformance, { method: "GET" });
      const merged = {
        ...JSON.parse(grid.content[0].text),
        performance: JSON.parse(performance.content[0].text).performance || null
      };
      return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }], isError: false };
    }
  );

  server.registerTool(
    "get_amazon_search",
    {
      title: "Amazon search positions for the store",
      annotations: { title: "Amazon search positions for the store", ...READ_ONLY },
      description:
        "For the audited store: its tracked Amazon keywords and, per keyword, the latest check: organicRank and sponsoredRank (best spot among organic and sponsored results, null when not in the first 100), pageOne counts, ours (matched listings with asin, position, sponsored and matchedBy), rivals (other brands on page 1 with organic and sponsored slots), top (first 10 results), change since the check before and history. Reads saved checks only, no cost. Needs an API key and a Fix Pack, Pro or Agency Workspace. Example: 'where do we show on Amazon for yoga mat?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(localPath(audit_id, "amazon-search"), getAmazonSearch, { method: "GET" })
  );

  server.registerTool(
    "set_amazon_search",
    {
      title: "Set the Amazon keywords, ASINs and brands to track",
      annotations: {
        title: "Set the Amazon keywords, ASINs and brands to track",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Save the store's Amazon search tracking: keywords (replaces the list; capped at 10 on a Fix Pack, 25 on Pro, 100 on Agency Workspace), marketplace, the store's ASINs and brand names used to find its listings, and weekly (re-check every keyword once a week from the data allowance). Fields left out keep their saved values. Returns the same body as get_amazon_search. Use it when the owner asks to track Amazon searches. Example: keywords ['yoga mat', 'cork yoga mat'], brands ['Acme'].",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(2).max(80)).max(100).optional().describe("Amazon searches to track"),
        marketplace: z
          .enum(["US", "CA", "MX", "UK", "DE", "FR", "IT", "ES", "IN", "JP", "AU"])
          .optional()
          .describe("Amazon store to check, default US"),
        asins: z
          .array(z.string().regex(/^[A-Za-z0-9]{10}$/))
          .max(200)
          .optional()
          .describe("The store's own ASINs"),
        brands: z.array(z.string().min(2).max(60)).max(10).optional().describe("The store's brand names on Amazon"),
        weekly: z.boolean().optional().describe("Re-check once a week")
      })
    },
    ({ audit_id, ...body }) => call(localPath(audit_id, "amazon-search"), saveAmazonSearch, { method: "PUT", body })
  );

  server.registerTool(
    "check_amazon_search",
    {
      title: "Check Amazon search positions now",
      annotations: {
        title: "Check Amazon search positions now",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Read the first 100 Amazon results for every tracked keyword (or only keywords, when sent) and save where the store shows. One paid lookup (about $0.004) per keyword from the plan's monthly data allowance; a keyword checked in the last 20 hours is free. Returns the same body as get_amazon_search plus errors. Use it after set_amazon_search, or when the owner asks where they rank on Amazon today. Example: keywords ['yoga mat'].",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(2).max(80)).max(100).optional().describe("Only these tracked keywords")
      })
    },
    ({ audit_id, keywords }) =>
      call(localPath(audit_id, "amazon-search/check"), checkAmazonSearch, {
        method: "POST",
        body: keywords ? { keywords } : {}
      })
  );

  server.registerTool(
    "publish_ad_draft",
    {
      title: "Add an approved ad to Google Ads or Microsoft Advertising, paused",
      annotations: {
        title: "Add an approved ad to Google Ads or Microsoft Advertising, paused",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Add a responsive search ad (for example one from write_ad_copy) to an existing ad group in the customer's connected Google Ads (paidAds.account.adGroups) or Microsoft Advertising account (paidAds.microsoftAccount.adGroups, pass platform: microsoft). The ad is created PAUSED, so nothing serves until the owner turns it on. Before calling, show the owner the ad group, final URL, every headline and description, and get their explicit approval; then pass confirm: true. 3-15 headlines of at most 30 characters, 2-4 descriptions of at most 90, final URL on the audited site. Needs an API key and a paid plan.",
      inputSchema: z.object({
        audit_id: auditId,
        ad_group_id: z.string().describe("id from paidAds.account.adGroups or paidAds.microsoftAccount.adGroups"),
        headlines: z.array(z.string()).min(3).max(15).describe("3 to 15 ad headlines, each at most 30 characters"),
        descriptions: z.array(z.string()).min(2).max(4).describe("2 to 4 ad descriptions, each at most 90 characters"),
        path1: z.string().optional().describe("First display URL path, like seo-audit"),
        path2: z.string().optional().describe("Second display URL path, like pricing"),
        final_url: z.string().optional().describe("Defaults to the ad group's current landing page"),
        platform: z
          .enum(["google", "microsoft"])
          .optional()
          .describe("Ad account to publish to: google (default) or microsoft"),
        confirm: z.literal(true).describe("true only after the owner approved this exact ad")
      })
    },
    ({ audit_id, confirm, ...draft }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/ad-drafts`, apiPublishAdDraft, {
        method: "POST",
        body: { ...draft, confirm }
      })
  );

  server.registerTool(
    "domain_links",
    {
      title: "Domain authority and links",
      annotations: { title: "Domain authority and links", ...READ_ONLY_WEB },
      description:
        "Authority score (0-100), referring-domain count and strongest referring domains for any domain, plus the link gap against up to 5 competitors (domains that link to them but not to you). From Common Crawl's monthly web graph. For sites audited on a paid plan and their competitors it also lists page-level backlinks with anchor text (links.backlinks). Needs an API key; without a paid plan it returns the score and counts only. Use it when the user asks who links to a site or how their links compare with rivals. Example: 'who links to example.com?'.",
      inputSchema: z.object({
        domain: z.string().describe("Domain or URL, like example.com"),
        competitors: z.array(z.string()).max(5).optional().describe("Competitor domains, like rival.com")
      })
    },
    ({ domain, competitors }) => {
      const query = new URLSearchParams({
        domain,
        ...(competitors?.length ? { competitors: competitors.join(",") } : {})
      });
      return call(`/v1/links?${query}`, apiLinkProfile);
    }
  );

  server.registerTool(
    "link_opportunities",
    {
      title: "Link opportunities",
      annotations: { title: "Link opportunities", ...READ_ONLY },
      description:
        "One ranked list of sites to ask for a link, for the site of a finished audit. Joins sites that link to your competitors but not to you (Common Crawl), sites ranking in Google for your tracked keywords (saved results pages), sites ChatGPT, Claude, Perplexity, Gemini and Google AI Overviews cite for your buyers' questions, and your uploaded server logs (sites already sending visits are left out; pages AI crawlers read most are listed). Sites you already contacted are moved to outreach. Also returns each tracked keyword's Google position over time (serpHistory). Needs an API key and a paid plan; without one it returns counts only. Use it when the user wants sites to ask for a link. Example: 'where can I get links like my competitors?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/link-opportunities`, apiGetLinkOpportunities)
  );

  server.registerTool(
    "get_data_asset_ideas",
    {
      title: "Linkable data asset ideas",
      annotations: { title: "Linkable data asset ideas", ...READ_ONLY },
      description:
        "Ranked ideas for original data pages that earn links, built from data the audited site already has: prices in its product markup, job postings, recipes, events and places it serves from the crawl, Search Console queries that ask for numbers (statistics, average, cost of, how many, benchmark, report, survey, trends, index), keyword volumes, and competitor pages that earn links from the competitor playbook upload. Each idea has a title, an asset type (stats page, price index, benchmark report, interactive calculator, map, dataset download or annual survey), the own data that feeds it with evidence, the search demand behind it, who would link to it and an outline of what to publish. Ranking is deterministic. Earned links only: it never suggests link exchanges, buying links, private blog networks or reciprocal links. Needs an API key and a paid plan; without one it returns the count only. Use it when the user asks how to earn links, for digital PR ideas or for linkable assets. Example: 'what data could we publish to get links?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/data-assets`, apiGetDataAssets)
  );

  server.registerTool(
    "record_outreach",
    {
      title: "Record link outreach",
      annotations: {
        title: "Record link outreach",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Record a step of link outreach to one site for the audited site, so link_opportunities stops suggesting it and tracks the result: contacted, replied, won (they linked; pass link_url), lost or skipped. Use it each time outreach to a prospect from link_opportunities moves on. Returns the saved outreach row. Needs an API key and a paid plan. Example: domain 'blog.com', status 'won', link_url 'https://blog.com/best-tools'.",
      inputSchema: z.object({
        audit_id: auditId,
        domain: z.string().describe("The prospect site's domain, like blog.com"),
        status: z
          .enum(OUTREACH_STATUSES)
          .describe("Where the outreach stands: contacted, replied, won, lost or skipped"),
        note: z.string().max(500).optional().describe("Who you wrote to, what you pitched"),
        link_url: z.string().optional().describe("The page that now links to you, when status is won")
      })
    },
    ({ audit_id, domain, status, note, link_url }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/outreach`, apiSaveOutreach, {
        method: "PUT",
        body: { domain, status, ...(note ? { note } : {}), ...(link_url ? { linkUrl: link_url } : {}) }
      })
  );

  server.registerTool(
    "do_not_contact",
    {
      title: "Outreach do-not-contact list",
      annotations: {
        title: "Outreach do-not-contact list",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "The account-wide list of email addresses and domains that link outreach must never email again, across every site and client. Replies asking to be removed are added on their own. Use check before suggesting or drafting outreach to a prospect: it says if the address or domain is blocked and if another of the user's sites emailed it in the last 30 days. Use add when someone says no or asks to be removed, and remove only when they agreed to hear from the user again. Needs an API key and a paid plan. Example: action 'check', to 'editor@blog.com', site 'client-a.com'.",
      inputSchema: z.object({
        action: z.enum(["list", "check", "add", "remove"]).describe("list, check, add or remove"),
        to: z.string().max(254).optional().describe("For check: the email address you'd write to"),
        domain: z.string().max(253).optional().describe("For check: the prospect site's domain, like blog.com"),
        site: z.string().max(253).optional().describe("The user's own site the outreach is for, like client-a.com"),
        entries: z
          .array(z.string().max(254))
          .max(500)
          .optional()
          .describe("For add: emails or domains, like ['editor@blog.com', 'news.com']; for remove: the one entry"),
        reason: z
          .enum(["opted_out", "refused", "manual"])
          .optional()
          .describe("For add: opted_out (asked to be removed), refused (said no) or manual")
      })
    },
    ({ action, to, domain, site, entries, reason }) => {
      const base = "/v1/outreach/do-not-contact";
      if (action === "check") {
        const query = new URLSearchParams(Object.entries({ to, domain, site }).filter(([, value]) => value)).toString();
        return call(`${base}/check?${query}`, apiCheckDoNotContact);
      }
      if (action === "add") {
        return call(base, apiAddToDoNotContact, {
          method: "POST",
          body: { entries: entries || [], ...(reason ? { reason } : {}), ...(site ? { site } : {}) }
        });
      }
      if (action === "remove") {
        return call(`${base}/${encodeURIComponent(entries?.[0] || domain || to || "")}`, apiRemoveFromDoNotContact, {
          method: "DELETE"
        });
      }
      return call(base, apiGetDoNotContact);
    }
  );

  server.registerTool(
    "list_post_stacks",
    {
      title: "Post stacks",
      annotations: { title: "Post stacks", ...READ_ONLY },
      description:
        "Post stacks for the site of a finished audit: per keyword, one original post per owned channel (LinkedIn, Facebook Page, Google Doc, GitHub Gist, YouTube community, your own subreddit, Instagram, Medium, X) pointing at your page, each with its draft, a prefilled composer link, where it was posted, whether it is live with the link, and whether it shows in saved Google results. Also lists tracked keywords not yet in the top 3 that have no stack (candidates). Needs an API key and a paid plan; without one it returns counts only. Use it before record_post or check_posts, to find a stack_id. Example: 'which posts have I planned?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks`, apiPostStacks)
  );

  server.registerTool(
    "create_post_stack",
    {
      title: "Draft a post stack for a keyword",
      annotations: {
        title: "Draft a post stack for a keyword",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Drafts one original, non-duplicate post per channel for a keyword, each linking (UTM-tagged) to the site's page for it. Nothing is published: the owner posts each draft from their own accounts and records the URL with record_post. Limits: one stack per keyword per 30 days and 5 stacks a week per site, to stay clear of Google's scaled content and site reputation policies. Use it when the user wants more places pointing at a page for a keyword not yet in the top 3. Returns the stack with one draft and composer link per channel. Uses the plan's AI allowance ($0.05). Needs an API key and a paid plan. Example: keyword 'invoice software for freelancers'.",
      inputSchema: z.object({
        audit_id: auditId,
        keyword: z.string().describe("The search the posts are for"),
        target_url: z
          .string()
          .optional()
          .describe("Your page to link; defaults to the page that ranks or matches best"),
        channels: z.array(z.enum(CHANNEL_IDS)).optional().describe("Defaults to the 7-channel stack"),
        subreddit: z.string().optional().describe("Your own subreddit, like r/acme, to prefill the Reddit composer")
      })
    },
    ({ audit_id, keyword, target_url, channels, subreddit }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks`, apiPostStacks, {
        method: "POST",
        body: { keyword, ...(target_url ? { target_url } : {}), ...(channels ? { channels } : {}), subreddit }
      })
  );

  server.registerTool(
    "record_post",
    {
      title: "Record where a post went live",
      annotations: {
        title: "Record where a post went live",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For one channel of a post stack: record the URL it was posted at (status becomes posted), mark it skipped, or save an edited body. The URL must be on that channel's site. Use it after the owner posts a draft from create_post_stack. Returns the updated stack. Needs an API key and a paid plan. Example: channel 'linkedin', post_url 'https://www.linkedin.com/posts/acme_123'.",
      inputSchema: z.object({
        audit_id: auditId,
        stack_id: z.string().describe("The stack's id from list_post_stacks or create_post_stack"),
        channel: z.enum(CHANNEL_IDS).describe("Which channel of the stack this is, like linkedin or gist"),
        status: z.enum(POST_STATUSES).optional().describe("New status; posted is set for you when post_url is given"),
        post_url: z.string().optional().describe("Where the post went live, on that channel's own site"),
        body: z.string().max(8000).optional().describe("An edited draft to keep instead of the AI draft")
      })
    },
    ({ audit_id, stack_id, ...input }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks/${encodeURIComponent(stack_id)}`, apiPostStacks, {
        method: "PUT",
        body: input
      })
  );

  server.registerTool(
    "check_posts",
    {
      title: "Check posted links are live",
      annotations: {
        title: "Check posted links are live",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Opens every posted URL of the audited site's post stacks (politely, honouring robots.txt) and saves whether it is live, still links to the site, is hidden by noindex, was removed, or sits behind a login wall. Use it a few days after posts go live, or when a post may have been removed. Returns each post's new state. Needs an API key and a paid plan. Example: run it weekly for the audit's site.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/post-stacks/check`, apiPostStacks, { method: "POST", body: {} })
  );

  server.registerTool(
    "publish_post",
    {
      title: "Publish a post stack draft",
      annotations: {
        title: "Publish a post stack draft",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Publishes one draft of a post stack from the owner's own connected account and records its URL: github_gist (public gist, needs a gist-only GitHub token saved in the app), google_doc (a Google Doc shared and published to the web, needs the owner's Google connection with Docs allowed) or linkedin (a public post, needs the owner's LinkedIn sign-in). Other channels can't be published by apps: use the draft's composeUrl. Takes audit_id, stack_id (from list_post_stacks) and channel, plus confirm: true. Returns the published post URL and the post's new status. This posts publicly in the owner's name, so call it only after the owner approved this exact draft; a post that is already live is refused. Needs an API key and a paid plan. Example: publish the github_gist draft of the stack for \"seo audit\" after the owner says yes.",
      inputSchema: z.object({
        audit_id: auditId,
        stack_id: z.string(),
        channel: z.enum(PUBLISHABLE_CHANNELS),
        confirm: z.literal(true).describe("true only after the owner approved publishing this exact draft")
      })
    },
    ({ audit_id, stack_id, channel }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/post-stacks/${encodeURIComponent(stack_id)}/publish`,
        apiPostStacks,
        { method: "POST", body: { channel } }
      )
  );

  const leadMode = z
    .enum(["agency", "dogfood"])
    .optional()
    .describe("agency (default): leads for the user's own SEO services. dogfood: SEO Fix Kit's own leads, owner only");

  server.registerTool(
    "list_social_leads",
    {
      title: "Social leads",
      annotations: { title: "Social leads", ...READ_ONLY },
      description:
        "Lists people on Reddit and X asking for SEO or AI answer help, best first. Use it when the user wants to see who to help today or to read a drafted reply. Returns each lead's post link, the asker's site, 2 to 3 findings from a quick check of that site, an intent score with reasons, the drafted reply with its disclosure line and warnings, and its status (new, replied, dismissed), plus the keyword settings and which sources are on. Drafts only: never post, reply, DM or vote for the user; they copy the draft or open the thread themselves. Needs an API key and Pro or Agency Workspace. Example: status 'new'.",
      inputSchema: z.object({
        mode: leadMode,
        status: z.enum(["new", "replied", "dismissed"]).optional().describe("Only leads with this status")
      })
    },
    ({ mode, status }) => {
      const query = new URLSearchParams({ mode: mode || "agency", ...(status ? { status } : {}) });
      return call(`/v1/social-leads?${query}`, socialLeads);
    }
  );

  server.registerTool(
    "find_social_leads",
    {
      title: "Scan Reddit and X for leads",
      annotations: {
        title: "Scan Reddit and X for leads",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description:
        "Searches the sources that are on (Reddit, X) for the saved keywords, skips posts already seen, scores intent and saves the posts that ask for help; each gets a quick check of the asker's site and a drafted reply a few minutes later. Use it when the user wants fresh leads now instead of waiting for the scan that runs every 4 hours. Returns what was fetched, kept and skipped, then the leads. 8 scans and 25 new leads a day; X reads cost $0.005 a post from the plan's data allowance. Nothing is posted. Needs an API key and Pro or Agency Workspace. Example: mode 'agency'.",
      inputSchema: z.object({ mode: leadMode })
    },
    ({ mode }) => call("/v1/social-leads/scan", socialLeads, { method: "POST", body: { mode: mode || "agency" } })
  );

  server.registerTool(
    "add_social_lead",
    {
      title: "Add a social lead by hand",
      annotations: {
        title: "Add a social lead by hand",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Saves a Reddit or X post the user found themselves, checks the site the asker mentions and drafts a helpful reply. The post itself is never fetched. Use it when the user pastes a thread where someone asks for SEO or AI answer help. Returns the lead with its findings and draft (duplicate: true when it was saved before). 30 a day. Nothing is posted. Needs an API key and Pro or Agency Workspace. Example: url 'https://www.reddit.com/r/SEO/comments/abc123/', text 'How do I get my bakery into ChatGPT? sweetcrumbs.example'.",
      inputSchema: z.object({
        mode: leadMode,
        url: z.string().max(500).describe("The post's link: reddit.com/r/…/comments/… or x.com/…/status/…"),
        text: z.string().min(10).max(4000).describe("What they asked, copied from the post"),
        title: z.string().max(300).optional().describe("The post's title, for Reddit"),
        site_url: z.string().max(300).optional().describe("Their site, when the post names it")
      })
    },
    ({ mode, ...body }) =>
      call("/v1/social-leads", socialLeads, { method: "POST", body: { mode: mode || "agency", ...body } })
  );

  server.registerTool(
    "update_social_lead",
    {
      title: "Mark a social lead or edit its draft",
      annotations: {
        title: "Mark a social lead or edit its draft",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Sets a lead's status to replied (the user posted a reply themselves), dismissed or new, and can save an edited draft, which is checked again for the disclosure line, links and length. Use it after the user replies to or skips a lead. Returns the updated lead. Never post the reply for them. Needs an API key and Pro or Agency Workspace. Example: lead_id from list_social_leads, status 'replied'.",
      inputSchema: z.object({
        lead_id: z.string().max(64).describe("The lead's id from list_social_leads"),
        status: z.enum(["new", "replied", "dismissed"]).optional().describe("The new status"),
        draft: z.string().max(4000).optional().describe("An edited reply to keep instead of the draft")
      })
    },
    ({ lead_id, ...body }) =>
      call(`/v1/social-leads/${encodeURIComponent(lead_id)}`, socialLeads, { method: "PATCH", body })
  );

  server.registerTool(
    "set_social_lead_settings",
    {
      title: "Set social lead keywords",
      annotations: {
        title: "Set social lead keywords",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Saves the keywords and subreddits the lead finder searches, its sources (reddit, x), the brand name and site used in each draft's disclosure line, and whether the scan every 4 hours is on. Use it when the user wants to change what the finder looks for or switch it on. Returns the saved settings. Needs an API key and Pro or Agency Workspace. Example: keywords ['need seo help', 'show up in ChatGPT'], brand 'Acme SEO', enabled true.",
      inputSchema: z.object({
        mode: leadMode,
        enabled: z.boolean().optional().describe("true runs the scan every 4 hours"),
        keywords: z.array(z.string().max(80)).max(10).optional().describe("What people write when they ask"),
        subreddits: z.array(z.string().max(21)).max(10).optional().describe("Subreddits to search in, like SEO"),
        sources: z
          .array(z.enum(["reddit", "x"]))
          .optional()
          .describe("Where to search"),
        brand: z.string().max(80).optional().describe("Your name or agency, for the disclosure line"),
        site_url: z.string().max(300).optional().describe("Your site")
      })
    },
    ({ mode, ...body }) =>
      call("/v1/social-leads/settings", socialLeads, { method: "PUT", body: { mode: mode || "agency", ...body } })
  );

  server.registerTool(
    "serp_insights",
    {
      title: "Google results insights",
      annotations: { title: "Google results insights", ...READ_ONLY },
      description:
        "What the saved Google results pages for an audit's tracked keywords show, with no new data calls: result features per keyword (AI Overview and where it sits, featured snippet owner, People also ask, videos, local pack, shopping) and whether the site shows above the fold; People also ask questions the ranking page does not answer; keywords where the wrong page ranks or Google switches pages; where the rank check and the connected Search Console average disagree by 3+ places or on the page; click-weighted share of voice against named competitors and its weekly trend; competitors found in the results; keyword groups with totals, and each group's weekly history (average position, top 3, top 10 and share of voice over the last 12 weeks, in tagHistory); topic clusters (keywords sharing 3+ result URLs with the cluster's top keyword); rank drops past the alert threshold; and a daily turbulence index for the market across all tracked results. Needs an API key and a paid plan; without one it returns counts only. Use it when the user asks why rankings moved or which search features to win. Example: 'which People Also Ask questions am I missing?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiGetSerpInsights)
  );

  server.registerTool(
    "serp_settings",
    {
      title: "Group keywords or set rank alerts",
      annotations: {
        title: "Group keywords or set rank alerts",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For the audited site: set the groups (tags) of one tracked keyword, replacing its old ones (pass keyword and tags, empty tags to clear), and/or set the site's rank alerts: how many positions a keyword may fall (or rise) before an alert (drop_by, 1-50, default 3), whether rises alert (notify_gains, rank.improved), which top-N positions alert when a keyword enters or leaves them (bands, default [3, 10]; entering sends rank.improved, leaving sends rank.dropped), and whether a switch of the ranking page alerts (notify_page_changes, rank.page_changed). Alerts go to the owner's email, webhooks and Slack, Teams or Discord. Use it when the user wants to group keywords or change when rank changes alert them. Returns the updated serp_insights. Needs an API key and a paid plan. Example: keyword 'crm for dentists', tags ['dental'], drop_by 5.",
      inputSchema: z.object({
        audit_id: auditId,
        keyword: z.string().max(200).optional().describe("A tracked keyword whose groups to replace"),
        tags: z.array(z.string().max(40)).max(5).optional().describe("Group names for that keyword; empty clears them"),
        drop_by: z.number().int().min(1).max(50).optional().describe("Places a keyword may fall before an alert, 1-50"),
        notify_gains: z.boolean().optional().describe("Alert when a keyword rises by drop_by places or more"),
        bands: z
          .array(z.number().int().min(1).max(100))
          .max(4)
          .optional()
          .describe("Top-N positions that alert on entering or leaving, like [3, 10]; empty turns them off"),
        notify_page_changes: z
          .boolean()
          .optional()
          .describe("Alert when a different page of the site ranks for a keyword")
      })
    },
    ({ audit_id, keyword, tags, drop_by, notify_gains, bands, notify_page_changes }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiSaveSerpSettings, {
        method: "PUT",
        body: {
          ...(keyword !== undefined ? { keyword, tags: tags || [] } : {}),
          ...(drop_by !== undefined ? { dropBy: drop_by } : {}),
          ...(notify_gains !== undefined ? { notifyGains: notify_gains } : {}),
          ...(bands !== undefined ? { bands } : {}),
          ...(notify_page_changes !== undefined ? { notifyPageChanges: notify_page_changes } : {})
        }
      })
  );

  server.registerTool(
    "tag_keywords",
    {
      title: "Add or remove a keyword group in bulk",
      annotations: {
        title: "Add or remove a keyword group in bulk",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For the audited site: add groups (tags) to many tracked keywords at once, and/or take groups off them, keeping their other groups (up to 5 groups a keyword). Keywords that aren't tracked or checked yet are skipped and counted in tagged.skipped. Use it when the user wants to group or ungroup a batch of keywords; use set_tag_rule instead when a rule describes the batch. Returns tagged (keywords changed, skipped, groups added) and the updated serp_insights. Needs an API key and a paid plan. Example: keywords ['crm pricing', 'crm cost'], add ['pricing'].",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(1).max(200)).min(1).max(1000).describe("Tracked keywords to change"),
        add: z.array(z.string().max(40)).max(5).optional().describe("Groups to add to every keyword"),
        remove: z.array(z.string().max(40)).max(5).optional().describe("Groups to take off every keyword")
      })
    },
    ({ audit_id, keywords, add, remove }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiSaveSerpSettings, {
        method: "PUT",
        body: { keywords, add: add || [], remove: remove || [] }
      })
  );

  server.registerTool(
    "list_tag_rules",
    {
      title: "List automatic keyword group rules",
      annotations: { title: "List automatic keyword group rules", ...READ_ONLY },
      description:
        "The audited site's rules that put tracked keywords in a group automatically, each with id, tag, match (contains, regex, url, position, volume), value and how many keywords it covers right now. Rules apply when groups are read, so they stay current. No data calls. Needs an API key and a paid plan. Use it before adding or deleting a rule. Example: 'which group rules do I have?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/tag-rules`, apiGetTagRules)
  );

  server.registerTool(
    "set_tag_rule",
    {
      title: "Add or delete an automatic keyword group rule",
      annotations: {
        title: "Add or delete an automatic keyword group rule",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "For the audited site: add a rule that keeps a keyword group up to date on its own, or delete one by id (from list_tag_rules). match is contains (words in the keyword), regex (a pattern, case-insensitive, up to 200 characters, no nested repeats), url (ranking page path; a value starting with / matches the start of the path), position (a band like 1-3, 4-10 or 11+) or volume (at least this many monthly searches, known volumes only). A keyword is in the group while it matches. Up to 50 rules a site. Returns the updated serp_insights with tagRules. Needs an API key and a paid plan. Example: tag 'blog', match 'url', value '/blog/'.",
      inputSchema: z.object({
        audit_id: auditId,
        tag: z.string().max(40).optional().describe("Group the rule adds keywords to"),
        match: z.enum(["contains", "regex", "url", "position", "volume"]).optional().describe("What the rule tests"),
        value: z.string().max(200).optional().describe("Words, pattern, path, position band or least searches"),
        delete_id: z.number().int().min(1).optional().describe("Id of a rule to delete instead")
      })
    },
    ({ audit_id, tag, match, value, delete_id }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-insights`, apiSaveSerpSettings, {
        method: "PUT",
        body: delete_id !== undefined ? { deleteRule: delete_id } : { addRule: { tag, match, value } }
      })
  );

  const PAID_CALL = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };

  server.registerTool(
    "keyword_research",
    {
      title: "Keyword research",
      annotations: { title: "Keyword research", ...PAID_CALL },
      description:
        "Keyword ideas and domain research from Google data. Seed modes (send seed), up to 100 keywords each with volume, difficulty, CPC, competition and intent: related, suggestions (phrases containing the seed), questions, ideas (same topic). Domain modes (target, default the audited site): ranked (up to 100 keywords it ranks for with position, URL and estimated traffic; for another domain, gap lists their top-20 keywords where the site ranks lower or not at all), paid (keywords it buys Google ads on: CPC, ad text, landing page, estimated spend), top_pages (pages by estimated organic traffic), overview (organic and paid traffic, keyword counts, new and lost keywords, history), traffic (labelled estimate of monthly Google visits with a low-high band, calibrated by the site's own Search Console clicks, plus Tranco and Cloudflare Radar ranks and measured AI assistant referrals). One paid call from the plan's data allowance per new seed or domain; cached 14-30 days. mode library (send seed) is free: the shared library of earlier lookups and anonymously shared Search Console queries. mode content (seed is a topic): up to 100 pages on other sites about it, with linksToYou marking sites that already link to you. amazon/youtube (seed): Amazon searches or YouTube suggestions; app_store/google_play: keywords an app ranks for. Returns research; keyword rows have tracked (already on the tracked list). Needs an API key and a paid plan. Example: mode 'questions', seed 'standing desk'.",
      inputSchema: z.object({
        audit_id: auditId,
        mode: z
          .enum([
            "related",
            "suggestions",
            "questions",
            "ideas",
            "ranked",
            "paid",
            "top_pages",
            "overview",
            "traffic",
            "library",
            "content",
            "amazon",
            "youtube",
            "app_store",
            "google_play"
          ])
          .describe(
            "A seed mode (related, suggestions, questions, ideas, library, content, amazon, youtube), a domain mode (ranked, paid, top_pages, overview, traffic), or an app mode (app_store, google_play; target is the store link or app id)"
          ),
        seed: z.string().max(80).optional().describe("Seed keyword for a seed mode, like standing desk"),
        target: z.string().max(200).optional().describe("A domain, like rival.com"),
        compare: z
          .array(z.string().max(200))
          .max(20)
          .optional()
          .describe("traffic mode only: up to 20 more domains to estimate side by side in one paid call"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code, like us or gb; defaults to the site's market")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-research`, apiKeywordResearch, { method: "POST", body })
  );

  server.registerTool(
    "backlink_history",
    {
      title: "Backlink summary and 12-month history",
      annotations: { title: "Backlink summary and 12-month history", ...PAID_CALL },
      description:
        "For a domain (default the audited site): live backlinks, referring domains, referring IPs, broken backlinks, spam score and domain rank, plus 12 months of backlinks, referring domains and new and lost referring domains per month, with the change over the year. Two paid calls from the plan's monthly data allowance per new domain; cached 7 days (summary) and 30 days (history). Use it when the user asks how a site's links are growing or shrinking. Returns the summary and 12 monthly rows. Needs an API key and a paid plan. Example: target 'rival.com'.",
      inputSchema: z.object({
        audit_id: auditId,
        target: z
          .string()
          .max(200)
          .optional()
          .describe("A domain to look up, like rival.com; defaults to the audited site")
      })
    },
    ({ audit_id, target }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/backlink-depth`, apiBacklinkDepth, {
        method: "POST",
        body: target ? { target } : {}
      })
  );

  server.registerTool(
    "backlink_report",
    {
      title: "Backlinks, referring domains, anchors, new and lost, link intersect",
      annotations: { title: "Backlinks, referring domains, anchors, new and lost, link intersect", ...PAID_CALL },
      description:
        "Up to 100 rows for a domain (default the audited site). report backlinks: the best live backlinks, one per linking domain, with anchor, follow and rank. referring_domains: linking domains by rank with backlink counts. anchors: anchor texts by referring domains. new_lost: links gained or lost in the last 30 days. intersect: sites that link to up to 3 rivals but not the audited site, with how many links each rival gets. broken: a rival's pages that now 404 but still get links, re-checked live, with the old page title from the Wayback Machine; the linking sites then join link_opportunities as broken-link prospects. One paid call from the plan's monthly data allowance per new lookup; cached 7 days. Returns the report name, the domain or rivals and up to 100 rows. Needs an API key and a paid plan. Use it when the user asks who links to a site, which links were lost, where to get links rivals have, or for broken link building. Example: report 'intersect', rivals ['rival.com'].",
      inputSchema: z.object({
        audit_id: auditId,
        report: z
          .enum(["backlinks", "referring_domains", "anchors", "new_lost", "intersect", "broken"])
          .describe(
            "Which list to return, like intersect for links rivals have and you lack, or broken for a rival's dead pages"
          ),
        target: z
          .string()
          .max(200)
          .optional()
          .describe("A domain to look up, like rival.com; defaults to the audited site"),
        rivals: z.array(z.string().max(200)).max(3).optional().describe("For intersect: rival domains, like rival.com")
      })
    },
    ({ audit_id, report, target, rivals }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/backlink-depth`, apiBacklinkDepth, {
        method: "POST",
        body: { report, ...(target ? { target } : {}), ...(rivals?.length ? { rivals } : {}) }
      })
  );

  server.registerTool(
    "bulk_domains",
    {
      title: "Compare up to 200 domains at once",
      annotations: { title: "Compare up to 200 domains at once", ...PAID_CALL },
      description:
        "For up to 200 domains in one go: domain rank (0 to 100), referring domains, referring main domains, estimated monthly organic traffic and the number of keywords each ranks for in the audited site's country. Three paid calls from the plan's monthly data allowance per new list (about $0.08 for 200 domains); cached 7 days. Returns one row per domain, plus missing when one of the three data sets didn't answer. Needs an API key and a paid plan. Use it when the user wants to sort a long list of prospects, competitors or link sources by strength. Example: targets ['rival.com', 'news.com'].",
      inputSchema: z.object({
        audit_id: auditId,
        targets: z.array(z.string().max(200)).min(1).max(200).describe("Domains to compare, like rival.com; up to 200"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country for traffic estimates, like GB; defaults to the audited site's country")
      })
    },
    ({ audit_id, targets, country }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/backlink-depth`, apiBacklinkDepth, {
        method: "POST",
        body: { report: "bulk", targets, ...(country ? { country } : {}) }
      })
  );

  server.registerTool(
    "keyword_gap",
    {
      title: "Keyword gap against competitors",
      annotations: { title: "Keyword gap against competitors", ...PAID_CALL },
      description:
        "Keywords that up to 5 competitor domains rank for in their top 20 where the audited site ranks lower or not at all, merged into one list sorted by how many competitors rank, with every domain's branded terms removed. groups splits the list by search intent (commercial, transactional, informational, navigational) with volume totals. Each keyword has volume, CPC, difficulty, the audited site's position and each competitor's position and URL; competitors gives each domain's estimated organic traffic and keyword count. One paid call from the plan's monthly data allowance per new domain, the audited site included; cached 14 days. Needs an API key and a paid plan. Use it when the user wants keywords competitors rank for and they don't. Example: 'what keywords does rival.com get that I don't?'.",
      inputSchema: z.object({
        audit_id: auditId,
        competitors: z.array(z.string().max(200)).min(1).max(5).describe("Domains, like rival.com"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-gap`, apiKeywordGap, { method: "POST", body })
  );

  server.registerTool(
    "find_competitors",
    {
      title: "Find search competitors",
      annotations: { title: "Find search competitors", ...PAID_CALL },
      description:
        "The domains that keep showing up in Google's results for the audited site's keywords, with their share of those results. It reads the results already stored for the site's tracked keywords first, at no cost; when that finds fewer than 3, one paid call returns the domains that share the most ranking keywords with the site, with shared keywords, average position, keyword count and estimated traffic (cached 14 days). Pass source stored to never spend. Feed the domains to keyword_gap. Needs an API key and a paid plan. Use it when the user doesn't know who they compete with in search. Example: 'who are my real search competitors?'.",
      inputSchema: z.object({
        audit_id: auditId,
        source: z
          .enum(["auto", "stored"])
          .optional()
          .describe(
            "auto reads stored results first and pays for one lookup only when they show fewer than 3 competitors; stored never spends"
          ),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/competitors`, apiFindCompetitors, { method: "POST", body })
  );

  server.registerTool(
    "keyword_metrics",
    {
      title: "Keyword volume, CPC and difficulty",
      annotations: { title: "Keyword volume, CPC and difficulty", ...PAID_CALL },
      description:
        'Google search volume, CPC, competition, difficulty and intent for up to 100 keywords, with clickValue (monthly volume times CPC, what that traffic would cost in ads). Use it to size pages like "X vs Y" or "X for Y" before writing them. One paid call from the plan\'s monthly data allowance per new list; cached 30 days. With global true it returns worldwide searches (all locations) and the top 10 countries for each keyword instead. Needs an API key and a paid plan.',
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z
          .array(z.string().min(1).max(80))
          .min(1)
          .max(100)
          .describe("Up to 100 keywords, like seo audit tool"),
        global: z.boolean().optional().describe("Worldwide volume with a per-country breakdown"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-metrics`, apiKeywordMetrics, { method: "POST", body })
  );

  server.registerTool(
    "serp_results",
    {
      title: "Check Google page one",
      annotations: { title: "Check Google page one", ...PAID_CALL },
      description:
        "Google's top 10 for one search term, with the audited site's position (null when it is not on page one), the domains an AI Overview cites, and result features such as People Also Ask. One paid results call from the plan's monthly data allowance; the same term is reused from cache for 6 days. Needs an API key and a paid plan. Use it when the user asks who ranks for a keyword right now. Returns the top results with position, URL and title.",
      inputSchema: z.object({
        audit_id: auditId,
        keyword: z.string().min(1).max(80).describe("The search to check, like seo audit tool"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Two-letter country code for the search market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/serp-results`, apiSerpResults, { method: "POST", body })
  );

  server.registerTool(
    "competitor_ads",
    {
      title: "See competitors' ads",
      annotations: { title: "See competitors' ads", ...PAID_CALL },
      description:
        "Competitors' ads on Google, Meta, TikTok and ChatGPT. Without competitor: the domains running Google ads on the site's tracked keywords, from rank checks already paid for, with links to their Meta and Google ad libraries (no paid call). With competitor: that domain's Google ad copy over time, its Google Ads Transparency ads with first and last shown dates (one paid call, cached 7 days), and its Meta and TikTok ads where the ad library source is connected (a paid call each, cached 7 days). With chatgpt true: asks ChatGPT up to 5 tracked keywords (or keywords) and lists the advertisers in its answers, one paid call per new keyword. Needs an API key and a paid plan. Use it when the user asks who advertises on their keywords or what a rival's ads say. Returns competitorAds with rivals, competitor or chatgpt. Example: competitor 'rival.com'.",
      inputSchema: z.object({
        audit_id: auditId,
        competitor: z.string().max(253).optional().describe("A competitor's domain, like rival.com"),
        chatgpt: z.boolean().optional().describe("Check the ads ChatGPT shows for tracked keywords"),
        keywords: z.array(z.string().max(80)).max(5).optional().describe("Keywords for the ChatGPT check, up to 5"),
        country: z.string().length(2).optional().describe("Two-letter country code for the ad market, like us or gb")
      })
    },
    ({ audit_id, ...body }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/competitor-ads`, apiCompetitorAds, { method: "POST", body })
  );

  server.registerTool(
    "competitor_playbook",
    {
      title: "Competitor content playbook",
      annotations: {
        title: "Competitor content playbook",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Without csv: the competitor playbook last built for the audited site, or null. With csv (a competitor's Top Pages export from Ahrefs, Semrush or any tool, or a plain list of their URLs): the competitor's page groups the site doesn't cover yet, ranked by their traffic, as a weekly content calendar. Building replaces the stored playbook. No data calls. Needs an API key and a paid plan. Use it when the user has a competitor's Top Pages export and wants a plan. Example: 'turn this Top Pages CSV into a content plan'.",
      inputSchema: z.object({
        audit_id: auditId,
        csv: z
          .string()
          .min(1)
          .max(8_000_000)
          .optional()
          .describe("A competitor Top Pages CSV export; leave out to reuse the last one")
      })
    },
    ({ audit_id, csv }) =>
      csv
        ? call(`/v1/audits/${encodeURIComponent(audit_id)}/competitor-playbook`, apiUploadCompetitorPlaybook, {
            method: "POST",
            body: { csv }
          })
        : call(`/v1/audits/${encodeURIComponent(audit_id)}/competitor-playbook`, apiGetCompetitorPlaybook)
  );

  server.registerTool(
    "get_keyword_trends",
    {
      title: "Long-run keyword trends",
      annotations: { title: "Long-run keyword trends", ...READ_ONLY },
      description:
        "Month-by-month search demand for up to 5 of the audited site's tracked keywords, from monthly volumes this account has stored over time (kept past what the volume providers still serve), with no new data calls. Interest is scaled 0-100 against the busiest month of the chosen keywords, Google Trends style, next to raw volume and the site's average Google position that month. Each keyword also gets its year-over-year change (last 3 months against the same months a year earlier) and its peak month. Pass keywords to choose them (default: the tracked keywords with the most history) and years (2 or 5; default all). Use it when the user asks whether demand is seasonal or falling. Needs an API key and a paid plan; without one it returns counts only. Example: keywords ['air fryer'], years 5.",
      inputSchema: z.object({
        audit_id: auditId,
        keywords: z.array(z.string().min(1).max(120)).max(5).optional().describe("Up to 5 tracked keywords to chart"),
        years: z
          .union([z.literal(2), z.literal(5)])
          .optional()
          .describe("How many years back: 2 or 5")
      })
    },
    ({ audit_id, keywords, years }) => {
      const query = new URLSearchParams();
      if (keywords?.length) query.set("keywords", keywords.join(","));
      if (years) query.set("years", String(years));
      const suffix = query.size ? `?${query}` : "";
      return call(`/v1/audits/${encodeURIComponent(audit_id)}/keyword-trends${suffix}`, apiGetKeywordTrends);
    }
  );

  server.registerTool(
    "import_rank_history",
    {
      title: "Import rank history from another tool",
      annotations: {
        title: "Import rank history from another tool",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Bring past Google positions into the audited site's rank history from another rank tracker's CSV export (Semrush Position Tracking, SE Ranking, AccuRanker, AgencyAnalytics, Wincher or any file with a Keyword column plus either Date and Position columns or one column per date). Rows are marked imported, never replace our own checks, and importing the same file twice adds nothing. Returns how many rows, keywords and dates were read and saved. Use it once when a user moves from another rank tracker. Needs an API key and a paid plan. Example: a Semrush Position Tracking export.",
      inputSchema: z.object({
        audit_id: auditId,
        csv: z.string().min(1).max(8_000_000).describe("The whole CSV export as text, header row first")
      })
    },
    ({ audit_id, csv }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/rank-history`, apiRankImport, { method: "POST", body: { csv } })
  );

  server.registerTool(
    "set_rank_devices",
    {
      title: "Track Google positions on desktop, mobile or both",
      annotations: {
        title: "Track Google positions on desktop, mobile or both",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Choose which device the audited site's Google rank checks use from the next audit: desktop (default), mobile, or both. Both checks half as many keywords on each device, so the plan's checks per audit stay the same, and mobile positions get their own history. Mobile needs the DataForSEO results provider; mobileReady says whether it is on. Leave devices out to read the current setting. Use it when the user cares about phone rankings. Returns the setting and mobileReady. Needs an API key and a paid plan. Example: devices 'both'.",
      inputSchema: z.object({
        audit_id: auditId,
        devices: z.enum(["desktop", "mobile", "both"]).optional().describe("desktop, mobile or both; leave out to read")
      })
    },
    ({ audit_id, devices }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/rank-devices`,
        apiRankDevices,
        devices ? { method: "PUT", body: { devices } } : undefined
      )
  );

  server.registerTool(
    "get_content_inventory",
    {
      title: "Monthly content grades for the site's busiest pages",
      annotations: { title: "Monthly content grades for the site's busiest pages", ...READ_ONLY },
      description:
        "For the audited site: its busiest Search Console pages (25 on Pro, 100 on Agency Workspace), each matched to the search that brings it the most clicks and graded 0-100 once a month against the pages ranking for that search (strong 80+, close 60-79, behind under 60). Returns clicks, impressions, the grade, last month's grade and the change, plus a summary and the months available. Pages down 10 or more points also send the content.grade_dropped alert. No new data calls. Needs a linked Search Console property, an API key and Pro or Agency Workspace. Use it when the user asks which pages need a refresh or how content quality is trending. Example: month '2026-12'.",
      inputSchema: z.object({
        audit_id: auditId,
        month: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .optional()
          .describe("YYYY-MM; leave out for the latest month")
      })
    },
    ({ audit_id, month }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/content-inventory${month ? `?month=${encodeURIComponent(month)}` : ""}`,
        apiContentInventory
      )
  );

  server.registerTool(
    "set_rank_engines",
    {
      title: "Track Bing and Yahoo positions too",
      annotations: {
        title: "Track Bing and Yahoo positions too",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Choose extra search engines whose top-10 positions are checked for the audited site's tracked keywords, beside Google: bing, yahoo, both, or none (an empty list). Checks run on the queue after each audit, paid from the plan's monthly data allowance, and drops alert like Google drops. Results arrive within minutes and show in the next report under engines. Needs the DataForSEO results provider; enginesReady says whether it is on. Leave engines out to read the current setting. Also sets one city or ZIP code (place) whose local Google top 10 is checked the same way, so a local business sees where it ranks from its own town; an ambiguous place returns suggestions to pick from, and an empty string stops it. Also sets the site's search country (market), which rank checks, keyword volumes, research and briefs use instead of the one implied by the domain ending, so a UK business on a .com is tracked in UK Google. Use it when the user asks about Bing, Yahoo or Copilot rankings, rankings in a city or ZIP code, or tracking in another country. Needs an API key and a paid plan. Example: engines ['bing'], place 'Leeds'.",
      inputSchema: z.object({
        audit_id: auditId,
        engines: z
          .array(z.enum(["bing", "yahoo"]))
          .max(2)
          .optional()
          .describe("Engines besides Google; leave out to read"),
        place: z
          .string()
          .max(120)
          .optional()
          .describe("City or ZIP code for local Google checks, a full name from suggestions, or '' to stop"),
        market: z
          .string()
          .max(2)
          .optional()
          .describe(
            "Two-letter search country for rank checks, volumes, research and briefs, or '' for the domain's own"
          )
      })
    },
    ({ audit_id, engines, place, market }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/rank-devices`,
        apiRankDevices,
        engines || place !== undefined || market !== undefined
          ? {
              method: "PUT",
              body: {
                ...(engines ? { engines } : {}),
                ...(place !== undefined ? { place } : {}),
                ...(market !== undefined ? { market } : {})
              }
            }
          : undefined
      )
  );

  server.registerTool(
    "set_tracked_keywords",
    {
      title: "Add or remove tracked keywords",
      annotations: {
        title: "Add or remove tracked keywords",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Edit the audited site's saved list of tracked keywords. Saved keywords are checked on every audit, scheduled ones included, before any Search Console picks, so target keywords you don't rank for yet are tracked too. Keywords pasted when starting an audit are saved automatically. The plan caps the list (cap); searchConsoleFill says how many slots are left for the site's top Search Console queries. Leave add and remove out to read the list. Needs an API key and a paid plan to add. Pass tags to put every added keyword in those groups. Use it when the user asks to track or stop tracking a keyword. Example: add ['crm for dentists'], tags ['dental'], remove ['old brand name'].",
      inputSchema: z.object({
        audit_id: auditId,
        add: z.array(z.string().min(1).max(120)).max(500).optional().describe("Keywords to start tracking"),
        remove: z.array(z.string().min(1).max(120)).max(500).optional().describe("Keywords to stop tracking"),
        tags: z.array(z.string().max(40)).max(5).optional().describe("Groups to put every added keyword in")
      })
    },
    ({ audit_id, add, remove, tags }) =>
      call(
        `/v1/audits/${encodeURIComponent(audit_id)}/rank-keywords`,
        apiRankKeywords,
        add?.length || remove?.length
          ? {
              method: "PUT",
              body: {
                add: (add || []).map((keyword) => (tags?.length ? { keyword, tags } : keyword)),
                remove: remove || []
              }
            }
          : undefined
      )
  );

  registerAiTrafficTools(server, call);
  server.registerTool(
    "get_rank_positions",
    {
      title: "Rank positions with daily history",
      annotations: { title: "Rank positions with daily history", ...READ_ONLY },
      description:
        "For an audit's tracked keywords: the latest Google position (top 10, checked after each audit and every day for keywords on daily checks), the Search Console position past the top 10, how deep that check looked, the ranking URL, change since the previous check and up to 14 days of positions. Also returns the plan's limits (keywords per audit, live checks per audit, daily keywords) and whether daily checks are on. With devices both, half the daily limit is checked on each device and rows carry a mobile position. No new data calls. Needs an API key and a paid plan. Use it when the user asks where they rank or how rankings changed. Example: 'where do I rank for seo audit tool?'.",
      inputSchema: z.object({ audit_id: auditId })
    },
    ({ audit_id }) => call(`/v1/audits/${encodeURIComponent(audit_id)}/rank-depth`, apiGetRankDepth)
  );

  server.registerTool(
    "set_daily_rank_checks",
    {
      title: "Turn daily rank checks on or off",
      annotations: {
        title: "Turn daily rank checks on or off",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Turn daily Google rank checks on or off for an audited site. When on, the busiest tracked keywords (up to the plan's daily limit, half of it on each device when devices are both) are checked every day in the top 10, and drops past the alert threshold send rank.dropped to the user's webhooks and Slack, Teams or Discord. Each check comes from the plan's monthly data allowance. Use it when the user wants to hear about rank drops within a day. Returns the saved setting. Pro and Agency Workspace only. Example: daily true.",
      inputSchema: z.object({
        audit_id: auditId,
        daily: z.boolean().describe("true checks the busiest keywords every day, false goes back to each audit")
      })
    },
    ({ audit_id, daily }) =>
      call(`/v1/audits/${encodeURIComponent(audit_id)}/rank-depth`, apiSaveRankDepth, {
        method: "PUT",
        body: { daily }
      })
  );

  server.registerTool(
    "get_link_alerts",
    {
      title: "Read link alert settings",
      annotations: {
        title: "Read link alert settings",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Read the account's link alert settings: auditEmails, lostLinkEmails and newLinkEmails (the switches), lostLinkEmailsActive and newLinkEmailsActive (whether those emails are really sent, which needs audit emails on too, with a note when they are paused) and newLinkScope. newLinkScope strong alerts only on new links from sites at least as strong as the site's typical linking site; all alerts on every new linking site. The scope applies to emails, webhooks (link.gained) and Slack, Teams, Discord or Google Chat alike. Use it when the user asks which link alerts they get.",
      inputSchema: z.object({})
    },
    () => call("/v1/link-alerts", apiGetLinkAlerts)
  );

  server.registerTool(
    "set_link_alerts",
    {
      title: "Change link alert settings",
      annotations: {
        title: "Change link alert settings",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Change the account's link alerts. new_link_scope all alerts on every new linking site, which helps spot spam bursts; strong (the default) only on sites at least as strong as the site's typical linking site. The scope applies to emails, webhooks (link.gained) and chat alerts, whether or not new link emails are on. new_link_emails and lost_link_emails turn those emails on or off; they are only sent while audit emails are on, so check newLinkEmailsActive and lostLinkEmailsActive, and read note when they are paused. New links are counted once per linking site, up to 20 sites a week per audited site. Returns the saved settings. Example: new_link_scope all.",
      inputSchema: z.object({
        new_link_scope: z.enum(["strong", "all"]).optional().describe("strong or all"),
        new_link_emails: z.boolean().optional().describe("Send new link emails"),
        lost_link_emails: z.boolean().optional().describe("Send lost link emails"),
        audit_emails: z
          .boolean()
          .optional()
          .describe("Audit emails; link emails are only sent while these are on, and this also covers audit reports")
      })
    },
    ({ new_link_scope, new_link_emails, lost_link_emails, audit_emails }) =>
      call("/v1/link-alerts", apiUpdateLinkAlerts, {
        method: "PATCH",
        body: { new_link_scope, new_link_emails, lost_link_emails, audit_emails }
      })
  );

  server.registerTool(
    "content_brief",
    {
      title: "Build a content brief",
      annotations: {
        title: "Build a content brief",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Read the pages that rank in Google's top results for a search term (or up to 5 URLs you pass) and return a brief: the terms they share with typical counts, the sections they have, and their typical length. plan is the one-shot brief: the target keyword and up to 8 secondary keywords with volume, CPC and difficulty, targetWords (the median length of the ranking pages), an H2/H3 outline built from the sections several ranking pages share plus the People also ask questions, a suggested title and meta description that fit Google's width, and with site, up to 5 of the site's own pages to link from. Returns brief_id for get_content_score. Pass draft (HTML or Markdown) to score it at once, with save_draft to keep it on the brief (the app's Your briefs list and the brief's share link show it), and status (planned, writing, done) to move it along. Customise it with notes for the writer, exclude_terms, add_terms, add_headings, add_questions and target_words; they stay on the brief and change its score everywhere. Reusing the same term within 7 days costs nothing; a new term uses one paid Google results call and one keyword volume call from the plan's monthly allowance. Needs an API key and a paid plan for Google results; pasted URLs work on any key, and on a paid plan still use one keyword volume call for a new term. Use it before writing or refreshing a page for a search term. Example: keyword 'best crm for dentists'.",
      inputSchema: z.object({
        keyword: z.string().min(1).max(120).describe("The search term the page should rank for"),
        site: z.string().max(200).optional().describe("The site the page is for, so its own pages are left out"),
        country: z.string().length(2).optional().describe("Two-letter market, like US or GB"),
        competitor_urls: z
          .array(z.string())
          .max(5)
          .optional()
          .describe("Up to 5 pages to compare against instead of Google's top results"),
        title: z.string().max(300).optional().describe("The draft's planned title tag"),
        draft: z.string().max(400000).optional().describe("The draft as HTML or Markdown, to score it at once"),
        save_draft: z
          .boolean()
          .optional()
          .describe(
            "Also save draft to the brief, so it shows in the app's Your briefs and on its share link. The draft it replaces is kept in the brief's history when another writer or client saved it, when this cuts 30% or more of a draft of 20+ words (at most once per 2 minutes per writer), when keep_previous is true, or otherwise at most every 10 minutes"
          ),
        keep_previous: z
          .boolean()
          .optional()
          .describe("With save_draft, keep the draft this save replaces in the brief's history whatever the timing"),
        status: z.enum(["planned", "writing", "done"]).optional().describe("Set the brief's status in Your briefs"),
        notes: z
          .string()
          .max(2000)
          .optional()
          .describe("Notes for the writer (angle, audience, call to action, links, deadline), shown with the brief"),
        exclude_terms: z
          .array(z.string().max(60))
          .max(50)
          .optional()
          .describe("Terms to drop from the brief and its score, like a rival's brand name"),
        add_terms: z
          .array(z.string().max(60))
          .max(30)
          .optional()
          .describe("Terms the page must use, added to the brief and its score"),
        add_headings: z.array(z.string().max(120)).max(20).optional().describe("Sections to add to the outline"),
        add_questions: z.array(z.string().max(160)).max(20).optional().describe("Questions the page must answer"),
        target_words: z.number().int().min(100).max(20000).optional().describe("Word target for the page")
      })
    },
    ({
      keyword,
      site,
      country,
      competitor_urls,
      title,
      draft,
      save_draft,
      keep_previous,
      status,
      notes,
      exclude_terms,
      add_terms,
      add_headings,
      add_questions,
      target_words
    }) =>
      call("/v1/content-briefs", apiCreateContentBrief, {
        method: "POST",
        body: {
          keyword,
          ...(site ? { site } : {}),
          ...(country ? { country } : {}),
          ...(competitor_urls ? { competitorUrls: competitor_urls } : {}),
          ...(draft !== undefined ? { title: title || "", html: draft } : {}),
          ...(save_draft ? { saveDraft: true } : {}),
          ...(save_draft && keep_previous ? { keepPrevious: true } : {}),
          ...(status ? { status } : {}),
          ...(notes !== undefined ? { notes } : {}),
          ...(exclude_terms ? { excludedTerms: exclude_terms } : {}),
          ...(add_terms ? { extraTerms: add_terms } : {}),
          ...(add_headings ? { extraHeadings: add_headings } : {}),
          ...(add_questions ? { extraQuestions: add_questions } : {}),
          ...(target_words ? { targetWords: target_words } : {})
        }
      })
  );

  server.registerTool(
    "get_brief_draft",
    {
      title: "Read a brief's draft and earlier versions",
      annotations: { title: "Read a brief's draft and earlier versions", ...READ_ONLY },
      description:
        "Read the draft saved on a content brief (title, body, updatedAt, and by: owner, writer or api, with client) and up to 20 earlier versions that later saves replaced, newest first (at, updatedAt, by, client, title, words); the oldest go first, but the newest from each writer or client stays unless more than 20 have saved. Pass at to get one version's full text. No data calls. Needs an API key. Use it before editing a saved draft, to see who changed it, or to find a version to bring back with restore_brief_draft. Example: brief_id from content_brief.",
      inputSchema: z.object({
        brief_id: z
          .string()
          .regex(/^[a-f0-9]{20}$/)
          .describe("Brief id returned by content_brief"),
        at: z
          .string()
          .regex(/^\d{1,15}$/)
          .optional()
          .describe("A version's at, to read that version's text")
      })
    },
    ({ brief_id, at }) => call(`/v1/content-briefs/${brief_id}/drafts${at ? `?at=${at}` : ""}`, apiContentDraftHistory)
  );

  server.registerTool(
    "restore_brief_draft",
    {
      title: "Bring back an earlier version of a brief's draft",
      annotations: {
        title: "Bring back an earlier version of a brief's draft",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description:
        "Save an earlier version of a content brief's draft back as the current draft. The draft it replaces is kept in the brief's history every time, so this can be undone the same way. Returns the new score and draft_updated_at. No data calls. Needs an API key. Use it when the user wants an older version back or to undo an overwrite. Get at from get_brief_draft.",
      inputSchema: z.object({
        brief_id: z
          .string()
          .regex(/^[a-f0-9]{20}$/)
          .describe("Brief id returned by content_brief"),
        at: z
          .string()
          .regex(/^\d{1,15}$/)
          .describe("The version's at, from get_brief_draft")
      })
    },
    ({ brief_id, at }) =>
      call(`/v1/content-briefs/${brief_id}/draft`, apiSaveContentDraft, { method: "POST", body: { restore_at: at } })
  );

  server.registerTool(
    "get_content_score",
    {
      title: "Score a draft against a brief",
      annotations: { title: "Score a draft against a brief", ...READ_ONLY },
      description:
        "Score a draft (HTML or Markdown) out of 100 against a saved content brief, with no data calls: missing and thin terms, length against the typical competing page, where the search term appears (title, H1, first 100 words, headings), sections to add, structured data the competing pages share and a short list of actions. Call it after each edit. Example: 'score this draft against my brief'.",
      inputSchema: z.object({
        brief_id: z
          .string()
          .regex(/^[a-f0-9]{20}$/)
          .describe("Brief id returned by content_brief"),
        title: z.string().max(300).optional().describe("Draft title, if it isn't in the HTML"),
        draft: z.string().max(400000).describe("The draft as HTML or plain text")
      })
    },
    ({ brief_id, title, draft }) =>
      call(`/v1/content-briefs/${brief_id}/score`, apiScoreContentDraft, {
        method: "POST",
        body: { title: title || "", html: draft }
      })
  );

  registerSearchConsoleTools(server, call, env);
  registerBingTools(server, call);
  registerAiVisibilityTools(server, call);
  registerAgencyTools(server, (path, handler, params, options) =>
    handler(forwardedRequest(request, path, options), env, params, new URL(request.url).origin, ctx).then((response) =>
      toolResult(response, cover(path, options))
    )
  );
  registerPrompts(server);
  return server;
}

const PAID_NOTE =
  " Reads the user's own connected Search Console (read-only); needs a Fix Pack, Pro or Agency Workspace. If Search Console isn't connected it returns connect_url for the user.";

const BING_NOTE =
  " Reads the user's own connected Bing Webmaster Tools through their saved API key; needs a Fix Pack, Pro or Agency Workspace. If Bing isn't connected it returns connect_url for the user.";
const WRITE_WEB = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };

function registerAiTrafficTools(server, call) {
  const site = z.string().describe("The site's domain, like example.com");
  const aiSearchPath = (host) => `/v1/sites/${encodeURIComponent(host)}/ai-search-performance`;
  server.registerTool(
    "gsc_ai_performance",
    {
      title: "Stored AI search impressions and citations",
      annotations: { title: "Stored AI search impressions and citations", ...READ_ONLY },
      description:
        "The site's AI search history: Search Console's generative AI numbers (impressions in AI Overviews and AI Mode by day, pulled from the connected Search Console every day, plus top pages, countries and devices from the latest import) and Bing AI Performance (citations by day, top grounding queries and pages). Kept past Google's 16-month and Bing's own limits, with monthly totals. Daily rows carry estimated: true when they were spread from a weekly or monthly export, and partial: true when they hold only some hours from a 24-hour export; AI share of search leaves part-days out. Use it when the user asks how often Google's or Bing's AI answers showed or cited the site, for example “how did AI Overview impressions change this year?”. Google's days come from the connected Search Console automatically, or from an import when the site has no Google connection; Bing's come only from an imported export, because Bing's API has no AI data. Needs an API key and a paid plan.",
      inputSchema: z.object({ site })
    },
    ({ site: host }) => call(aiSearchPath(host), apiGetAiSearchPerformance)
  );
  server.registerTool(
    "import_ai_performance",
    {
      title: "Import an AI search report export",
      annotations: {
        title: "Import an AI search report export",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Save a Search Console generative AI report export (source google) or a Bing Webmaster Tools AI Performance export (source bing) into the site's AI search history. Pass CSV text as csv, or an Excel file or zip of CSVs as base64. An exact daily import replaces the same days. Weekly, monthly and 24-hour exports are spread or summed into days marked estimated, and an estimate never replaces exact numbers. A newer weekly or monthly total replaces a stored one whose week edges differ. To undo a wrong import, use clear_ai_performance. Use it when the user hands you one of these exports, for example a Chart.csv from Search Console's Generative AI report. Returns what was read and how many days were saved. Needs an API key and a paid plan.",
      inputSchema: z.object({
        site,
        source: z
          .enum(["google", "bing"])
          .describe("google for Search Console's generative AI report, bing for Bing AI Performance"),
        csv: z.string().max(5_000_000).optional().describe("The export as CSV text"),
        base64: z.string().max(7_000_000).optional().describe("An .xlsx or .zip export, base64-encoded")
      })
    },
    ({ site: host, source, csv, base64 }) =>
      call(`${aiSearchPath(host)}?source=${source}`, apiPostAiSearchPerformance, {
        method: "POST",
        body: base64 ? { base64 } : { csv: csv || "" }
      })
  );
  server.registerTool(
    "clear_ai_performance",
    {
      title: "Clear imported AI search data",
      annotations: {
        title: "Clear imported AI search data",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Remove imported AI search history so a wrong or misread export can be undone before importing the right one. Give source to clear only Search Console (google) or Bing (bing), and from and to (YYYY-MM-DD) to clear a range: weekly or monthly totals that touch the range go with the days they were spread over, while exact days outside the range stay. With no range the site's whole AI history for that source is removed. Ask the user before calling it. Returns how many days and period totals were removed. Needs an API key and a paid plan.",
      inputSchema: z.object({
        site,
        source: z.enum(["google", "bing"]).optional().describe("Leave out to clear both"),
        from: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("First day to clear, YYYY-MM-DD"),
        to: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Last day to clear, YYYY-MM-DD")
      })
    },
    ({ site: host, source, from, to }) => {
      const query = new URLSearchParams(Object.entries({ source, from, to }).filter(([, value]) => value)).toString();
      return call(`${aiSearchPath(host)}${query ? `?${query}` : ""}`, apiDeleteAiSearchPerformance, {
        method: "DELETE"
      });
    }
  );
  server.registerTool(
    "get_ai_crawlers",
    {
      title: "AI crawler visits to a site",
      annotations: { title: "AI crawler visits to a site", ...READ_ONLY },
      description:
        "What the site's crawler beacon saw in the last 30 days: hits from AI crawlers (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, PerplexityBot and others) next to Googlebot and Bingbot, the pages AI crawlers read most, their errors, crawlers that went silent, pages crawled but never cited, and crawlToVisit: for each AI engine, how many crawls it took per visit it sent back (from the site's real-visitor script), with a weekly trend, and policy: per AI bot whether to allow, watch, charge (Cloudflare pay per crawl) or block training, with why, the robots.txt lines and a Content-Signal line to paste. Returns connected false with setup steps when no beacon is installed. Needs an API key and a paid plan. Use it when the user asks which AI bots read their site and what to allow or block. Example: 'is GPTBot crawling my site?'.",
      inputSchema: z.object({ site })
    },
    ({ site: host }) => call(`/v1/sites/${encodeURIComponent(host)}/ai-crawlers`, apiGetAiCrawlers)
  );
  server.registerTool(
    "get_agent_desk",
    {
      title: "Questions AI agents asked the site",
      annotations: { title: "Questions AI agents asked the site", ...READ_ONLY },
      description:
        "What AI agents asked the site's hosted agent desk in the last 30 days: total questions, how many its pages answered, questions per agent (ChatGPT, Claude, Perplexity, Gemini and others), the most asked questions, and the questions no page answers, which are the content gaps agents hit. Also returns the desk's endpoints and proxy snippets. Use it when the user asks what agents want to know about them or what to write next. Returns enabled false with how to turn it on when the desk is off. Pro and Agency Workspace only. Example: site 'example.com'.",
      inputSchema: z.object({ site })
    },
    ({ site: host }) => call(`/v1/sites/${encodeURIComponent(host)}/agent-desk`, apiGetAgentDesk)
  );
  server.registerTool(
    "get_ai_referrals",
    {
      title: "AI referral visits from GA4",
      annotations: { title: "AI referral visits from GA4", ...READ_ONLY_WEB },
      description:
        "A GA4 report of visits sent by AI assistants (ChatGPT, Perplexity, Gemini, Copilot, Claude, DeepSeek, Meta AI, You.com) to the site: sessions and key events by assistant and landing page, key events per session for AI visitors against organic search, pages that get Google organic visits but no AI visits, and crawls per AI visit when a crawler beacon is installed. Reads the user's own connected Google Analytics (read-only); needs a paid plan. If Analytics isn't connected it returns connect_url for the user. Example: 'how many visits did ChatGPT send me this month?'.",
      inputSchema: z.object({
        site,
        period: z.enum(["7d", "28d", "90d"]).optional().describe("How far back to look; 28d when left out")
      })
    },
    ({ site: host, period }) =>
      call(`/v1/sites/${encodeURIComponent(host)}/ai-referrals${period ? `?period=${period}` : ""}`, apiGetAiReferrals)
  );
  server.registerTool(
    "get_clarity_insights",
    {
      title: "Microsoft Clarity visits and UX problems",
      annotations: { title: "Microsoft Clarity visits and UX problems", ...READ_ONLY },
      description:
        "Reads the daily Microsoft Clarity snapshots we import for the site from the owner's own Clarity project: sessions, sessions Clarity tags as AI referrals (ChatGPT, Copilot, Perplexity, Gemini, Claude and other AI platforms) by engine and day, and pages where visitors hit rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling, each with the share of sessions affected, a severity and what to fix. Clarity is its own source: its AI sessions are not added to GA4 or real-visitor counts. Use it when the user asks which pages frustrate visitors, why a page loses people, or how many AI-referred visits Clarity saw. Returns connected false with setup steps when Clarity isn't connected. Reads stored data only, so it never uses the site's 10 daily Clarity exports. Example: site 'example.com', days 28.",
      inputSchema: z.object({
        site,
        days: z
          .number()
          .int()
          .min(1)
          .max(90)
          .optional()
          .describe("Days of snapshots to read, 1 to 90; 28 when left out")
      })
    },
    ({ site: host, days }) =>
      call(`/v1/sites/${encodeURIComponent(host)}/clarity${days ? `?days=${days}` : ""}`, apiGetClarity)
  );
}

const AI_VISIBILITY_NOTE =
  " Needs an API key and the Pro or Agency Workspace plan. Sites are added and edited in the app at /beta/ai-visibility.";

function registerAiVisibilityTools(server, call) {
  const siteId = z.string().uuid().optional().describe("AI visibility site id; leave out to list every tracked site");
  server.registerTool(
    "get_ai_visibility",
    {
      title: "AI visibility",
      annotations: { title: "AI visibility", ...READ_ONLY },
      description: `How AI answer engines answer the user's tracked buyer questions. Without site_id: every tracked site with its latest mention rate, citation rate, share of voice and what to do next. With site_id: every question per engine, answer excerpts, cited sources, lost citations with win-back drafts. Each check also says, per question, whether ChatGPT doesn't search, searches but doesn't find the site's pages, finds a page but doesn't cite it, or cites the site (latest.summary.chatgptVerdicts, unknown when there's no search data), with a next step. Reads saved checks only; no engine calls. Use it when the user asks whether ChatGPT, Perplexity or Gemini mention them. Example: no site_id to see every site first. Returns, per AI engine, how often the brand appears and which competitors are named instead, and the same rates split by branded vs non-branded questions and by intent (latest.summary.segments; nonbranded:all is the number to grow). Every rate has a 95% range beside it (mentionRange, citationRange, per engine in byProvider, shareRange on share of voice, recommendedRange and topPickRange); moves since the last check (moves, moves.byEngine) say withinNoise when the two ranges overlap. Quote the range with the rate, and call a move within normal variation when withinNoise is true.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: siteId })
    },
    ({ site_id }) =>
      site_id
        ? call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}`, getAiVisibilitySite)
        : call("/v1/ai-visibility/sites", getAiVisibility)
  );
  const aiSettings = {
    brand: z.string().max(60).optional().describe("Brand name as people write it, like Acme"),
    competitors: z.array(z.string().max(200)).max(5).optional().describe("Competitor domains or names, like rival.com"),
    prompts: z
      .array(
        z.union([
          z.string().max(200),
          z.object({
            text: z.string().max(200),
            intent: z.enum(["informational", "commercial", "transactional"]).optional(),
            branded: z.boolean().optional()
          })
        ])
      )
      .max(25)
      .optional()
      .describe(
        "Questions buyers ask, like best crm for small teams; suggested from the audit when left out. Up to 25. Branded and intent tags are worked out; pass { text, intent, branded } to set them"
      ),
    engines: z
      .array(z.string().max(40))
      .max(12)
      .optional()
      .describe(
        `Engine keys to ask: ${ENGINE_KEYS.join(", ")} (chatgpt, claude and grok also work). Every included engine when left out; unknown keys are refused with the list of engines that are on`
      ),
    facts: z.string().max(1200).optional().describe("Facts answers should get right, like prices and locations"),
    personas: z
      .array(z.string().max(60))
      .max(3)
      .optional()
      .describe("Who is asking, rotated across questions at no extra cost, like a small agency owner"),
    places: z
      .array(z.string().max(60))
      .max(3)
      .optional()
      .describe("Where the asker is, rotated across questions at no extra cost, like Austin, Texas"),
    repeats: z
      .number()
      .int()
      .min(1)
      .max(3)
      .optional()
      .describe("Times each question is asked per check for steadier numbers, within the plan's answer cap"),
    dailyTop: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Top questions also checked daily (0 turns daily checks off), within the plan's daily cap"),
    local: z
      .object({
        category: z.string().max(80).describe("What the business is, like emergency plumber"),
        areas: z.array(z.string().max(80)).min(1).max(9).describe("Areas served, like Austin,Texas,United States"),
        business: z.string().max(80).optional().describe("The name on its listings, if it differs from the brand")
      })
      .nullable()
      .optional()
      .describe("Local mode: asks best-in-area questions per area; null turns it off")
  };
  server.registerTool(
    "track_ai_visibility",
    {
      title: "Start tracking a site in AI answers",
      annotations: {
        title: "Start tracking a site in AI answers",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description: `Adds a site to AI visibility tracking with its brand, competitors, buyer questions and engines; questions come from the site's latest audit when left out. The first check runs within a day, then weekly, inside the plan's site limit. No engine calls now. Returns the tracked site with its id. Example: url 'example.com', competitors ['rival.com'].${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ url: z.string().max(200).describe("The site, like example.com"), ...aiSettings })
    },
    (input) => call("/v1/ai-visibility/sites", createAiVisibilitySite, { method: "POST", body: input })
  );
  server.registerTool(
    "update_ai_visibility",
    {
      title: "Change what AI visibility tracks for a site",
      annotations: {
        title: "Change what AI visibility tracks for a site",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Changes a tracked site's brand, competitors, questions, engines or facts, or pauses and resumes it. Fields left out keep their value; at least one question must stay. Returns the updated site. A question taken from a Search Console idea goes to every tracked engine, including the ChatGPT and Gemini apps, so add one only when the owner picked it. Example: site_id from get_ai_visibility, prompts ['best crm for startups'].${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        ...aiSettings,
        status: z.enum(["active", "paused"]).optional().describe("paused stops checks until set back to active"),
        followUpAutoTrack: z
          .boolean()
          .optional()
          .describe(
            "true adds the follow-up questions AI answers suggest most to the tracked questions after each check, up to 2 a check on Pro and 5 on Agency Workspace, within 25 questions"
          )
      })
    },
    ({ site_id, ...input }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}`, updateAiVisibilitySite, {
        method: "PATCH",
        body: input
      })
  );
  server.registerTool(
    "untrack_ai_visibility",
    {
      title: "Stop tracking a site in AI answers",
      annotations: {
        title: "Stop tracking a site in AI answers",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Stops AI visibility tracking for a site and deletes its saved answers and check history, freeing a place in the plan's site limit. It can't be undone: confirm with the owner first, and pass confirm: true. To stop checks but keep the history, use update_ai_visibility with status paused instead. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        confirm: z.literal(true).describe("true once the owner agreed to delete the history")
      })
    },
    ({ site_id }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}`, deleteAiVisibilitySite, { method: "DELETE" })
  );
  server.registerTool(
    "run_ai_visibility",
    {
      title: "Check a tracked site in AI answers now",
      annotations: {
        title: "Check a tracked site in AI answers now",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description: `Starts a full AI visibility check of a tracked site now instead of waiting for its weekly check. Use it when the owner just added questions with update_ai_visibility or shipped a fix and wants fresh answers, for example before get_ai_fix_verdict. It is included in the plan at no extra cost, runs at most once per 24 hours per site, and usually finishes within an hour. Returns queued: true, or COOLDOWN when the site was checked in the last 24 hours, or RUNNING when a check is already going. Read the results with get_ai_visibility once it finishes. Pass confirm: true once the owner wants the check. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        confirm: z.literal(true).describe("true once the owner wants a check now")
      })
    },
    ({ site_id }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/run`, runAiVisibilitySiteNow, { method: "POST" })
  );
  server.registerTool(
    "get_ai_visibility_ideas",
    {
      title: "Question ideas to track in AI answers",
      annotations: { title: "Question ideas to track in AI answers", ...READ_ONLY },
      description: `Suggests buyer questions a tracked site isn't tracking yet, from its Search Console queries, People also ask boxes and AI fan-out questions (the searches ChatGPT actually ran for tracked questions when available, else the searches the latest report's AI follow-up search check found), with how many more fit. No engine calls. Add the ones the owner picks with update_ai_visibility. ${AI_VISIBILITY_SEARCH_IDEA_NOTE} Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/ideas`, getAiVisibilityIdeas)
  );
  server.registerTool(
    "get_ai_follow_up_questions",
    {
      title: "Questions AI suggests next",
      annotations: { title: "Questions AI suggests next", ...READ_ONLY },
      description: `Lists the follow-up questions AI engines suggested with their answers to a tracked site's questions (Perplexity related questions, People also ask in Google AI Mode results, Brave FAQ), most suggested first, with how many answers suggested each, which engines, the tracked question that led to it, first and last seen, and whether it is tracked. Also room (more questions that fit) and autoTrack. Read from saved answers; no engine calls. Track one the owner picks with track_ai_follow_up_question. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/follow-ups`, getAiFollowUps)
  );
  server.registerTool(
    "track_ai_follow_up_question",
    {
      title: "Track a question AI suggested",
      annotations: {
        title: "Track a question AI suggested",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description: `Adds one question from get_ai_follow_up_questions to the site's tracked questions, so every tracked engine is asked it from the next check. Refused with PROMPT_LIMIT when the site already tracks 25 questions. No engine calls now. Example: site_id from get_ai_visibility, question 'which crm is easiest to set up'.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        question: z.string().min(1).max(200).describe("The question text from get_ai_follow_up_questions")
      })
    },
    ({ site_id, question }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/follow-ups/track`, trackAiFollowUp, {
        method: "POST",
        body: { question }
      })
  );
  server.registerTool(
    "get_ai_visibility_topics",
    {
      title: "AI answers compared with Google rankings by topic",
      annotations: { title: "AI answers compared with Google rankings by topic", ...READ_ONLY },
      description: `Compares, topic by topic, how a tracked site ranks in stored Google results with how often AI answers name it, so topics strong in one and weak in the other stand out. No engine calls. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/topics`, getAiVisibilityTopics)
  );
  server.registerTool(
    "get_ai_consensus_check",
    {
      title: "Which of the site's claims other sites back up",
      annotations: { title: "Which of the site's claims other sites back up", ...READ_ONLY },
      description: `AI answers repeat claims many independent sources agree on. Takes the key claims a tracked site makes about itself (what it is, who it's for, prices, awards, specialties, "best X in Y") from its latest report and checks whether outside sources back each one: sites cited by stored AI answers that repeat the claim, saved brand mentions, and imported backlink anchors. Claims with status only_you are said only by the site; each weak claim lists 3-5 sites to pitch, picked from domains AI already cites for related questions (list and review pages first, competitors and forums left out). No engine calls. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/consensus`, getAiVisibilityConsensus)
  );
  server.registerTool(
    "get_ai_sentiment",
    {
      title: "What AI answers think of the brand and its rivals",
      annotations: { title: "What AI answers think of the brand and its rivals", ...READ_ONLY },
      description: `Tone of AI answers toward a tracked brand, overall and per engine, plus opinions by aspect (price, quality, features, ease of use, support, reliability, speed, integrations, trust) for the brand and each tracked competitor, and the aspects that drive negative opinions of the brand compared with the best competitor. From the latest full check; no engine calls. Use it when the user asks what ChatGPT or Gemini say about them, or why answers prefer a rival. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/sentiment`, getAiVisibilitySentiment)
  );
  server.registerTool(
    "get_ai_cited_sources",
    {
      title: "Sites AI answers cite, ranked by value for money",
      annotations: { title: "Sites AI answers cite, ranked by value for money", ...READ_ONLY },
      description: `Third-party sites that AI answers cite for a tracked site's questions, cheapest per citation first. Each row has the answers, questions and engines that cite it, whether the brand is already on its most cited page (youMentioned; null when not checked), sellsPosts (write-for-us, guest-post, sponsored-post or advertise pages, or hundreds of outbound links), cost (tier community, listing, editorial or paid, costUsd, costSource "their page" when a price was found on their sale page, otherwise "estimate", and basis), costPerCitation and valueScore (citations per $100; free placements count as $25 of time). From the latest full check; no engine calls. Use it when the user asks where to get listed or which sites to pitch to show up in AI answers. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/cited-sources`, getAiVisibilityCitedSources)
  );
  server.registerTool(
    "get_ai_visibility_trend",
    {
      title: "AI visibility trend",
      annotations: { title: "AI visibility trend", ...READ_ONLY },
      description: `Mention rate, citation rate and share of voice for each full check of a tracked site, oldest first, with engine model changes marked; the last 7 daily checks of its top questions; and citations lost and the ChatGPT search verdict per question (latest.chatgptVerdicts) at the latest check. No engine calls. Use it when the user asks if AI visibility is improving. Returns rows oldest first. Example: site_id from get_ai_visibility.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({ site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility") })
    },
    ({ site_id }) => call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/trend`, getAiVisibilityTrend)
  );
  server.registerTool(
    "get_ai_fix_verdict",
    {
      title: "Did a fix move AI visibility",
      annotations: { title: "Did a fix move AI visibility", ...READ_ONLY },
      description: `Before-and-after verdicts for a tracked site's recent fixes, fix pull requests, Fix Packs and notes, or for one chosen day. Compares AI answers to the same questions from the same engines before and after: named and cited rates, the change with a 95% interval, a verdict (moved_up, moved_down, no_clear_change, too_early, no_baseline) and other changes in the window such as Google updates. Reads saved answers only; no engine calls. Use it when the user asks whether a change they shipped helped in ChatGPT, Perplexity or Gemini. Example: site "example.com", day "2026-11-30". Returns up to 10 verdicts, newest first, each with a one-line sentence.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site: z.string().describe("The tracked site's domain, like example.com"),
        day: z.string().optional().describe("One day to judge, like 2026-11-30; leave out for the last 10 changes"),
        window: z
          .number()
          .int()
          .min(7)
          .max(90)
          .optional()
          .describe("Days on each side to compare, 7 to 90; 28 when left out")
      })
    },
    ({ site: host, day, window }) => {
      const query = new URLSearchParams();
      if (day) query.set("day", day);
      if (window) query.set("window", String(window));
      const suffix = query.size ? `?${query}` : "";
      return call(`/v1/sites/${encodeURIComponent(host)}/ai-fix-verdicts${suffix}`, apiGetAiFixVerdicts);
    }
  );
  server.registerTool(
    "ai_visibility_explore",
    {
      title: "Ask AI engines one question",
      annotations: {
        title: "Ask AI engines one question",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description: `Ask one question of ChatGPT, Claude, Perplexity, Gemini, Grok, Meta AI or Brave top 10 (those switched on) with live web search, and get each answer, its sources and, given brand or host, whether it names and cites that brand. ChatGPT app answers also list the searches it ran (fanOut), pages it read but didn't cite (retrieved, own marks the host's pages) and brands it named. Call it first without confirm: it returns the cost estimate and how many of today's explore answers are left (Pro 20, Agency 60). Show that to the user, then call again with confirm true. Each engine answer is one paid call included in the plan. Example: 'how often does ChatGPT mention acme next to rival?'.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        prompt: z.string().min(3).max(400).describe("The question a buyer would ask"),
        engines: z
          .array(z.enum(["openai", "anthropic", "perplexity", "gemini", "xai", "meta", "brave"]))
          .optional()
          .describe("Engines to ask; default every engine that is on"),
        brand: z.string().max(60).optional().describe("Brand name to look for in answers, like Acme"),
        host: z.string().max(300).optional().describe("The brand's site, like example.com"),
        competitors: z
          .array(z.string().max(200))
          .max(5)
          .optional()
          .describe("Up to 5 competitor brands or domains, like rival.com"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Country to ask from, like GB; default the host's search country, else no location"),
        confirm: z.literal(true).optional().describe("true only after the user saw the estimate")
      })
    },
    (input) => call("/v1/ai-visibility/explore", exploreAiVisibility, { method: "POST", body: input })
  );
  server.registerTool(
    "ai_prompt_volumes",
    {
      title: "How often people ask AI these questions",
      annotations: { title: "How often people ask AI these questions", ...WRITE_WEB },
      description: `Monthly AI search volume (how often people ask AI assistants a question) for every question a tracked site tracks, plus up to 50 in all with extra keywords, in the site's search country, with 12 months of history. About $0.01 a call from the plan's monthly data allowance; the same list is free for 30 days after. Example: site_id from get_ai_visibility, keywords from get_ai_visibility_ideas to rank ideas by demand.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        site_id: z.string().uuid().describe("AI visibility site id, from get_ai_visibility"),
        keywords: z
          .array(z.string().max(400))
          .max(50)
          .optional()
          .describe("Extra questions to size, like ideas the owner is weighing")
      })
    },
    ({ site_id, keywords }) =>
      call(`/v1/ai-visibility/sites/${encodeURIComponent(site_id)}/prompt-volumes`, getAiPromptVolumes, {
        method: "POST",
        body: keywords ? { keywords } : {}
      })
  );
  server.registerTool(
    "ai_mentions_lookup",
    {
      title: "How AI answers mention any brand or domain",
      annotations: {
        title: "How AI answers mention any brand or domain",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true
      },
      description: `Looks up how Google AI Overviews or ChatGPT mention any brand or domain, tracked or not: total mentions and their AI search volume, the sites those answers cite most, the pages of the domain they cite, other brands named alongside, and new and lost mentions by month for 6 months. ChatGPT data covers the US in English only. Call it first without confirm: it returns the cost (about $0.30 from the plan's monthly data allowance) and what is left. Show that to the user, then call again with confirm true. The same lookup is free for 7 days. Example: 'how often do AI Overviews mention rival.com in the UK?'.${AI_VISIBILITY_NOTE}`,
      inputSchema: z.object({
        target: z.string().min(2).max(300).describe("A domain like rival.com, or a brand name like Rival"),
        platform: z.enum(["google", "chat_gpt"]).optional().describe("google (AI Overviews, default) or chat_gpt"),
        country: z
          .string()
          .length(2)
          .optional()
          .describe("Country for AI Overviews, like GB; default the search country of host or the domain, else US"),
        host: z
          .string()
          .max(253)
          .optional()
          .describe("The user's tracked site, like example.co.uk, so the lookup is asked from that site's country"),
        confirm: z.literal(true).optional().describe("true only after the user saw the estimate")
      })
    },
    (input) => call("/v1/ai-visibility/mentions", lookupAiMentions, { method: "POST", body: input })
  );
}

function registerBingTools(server, call) {
  const site = z.string().optional().describe("Bing site (https://example.com/) or a domain; optional with one site");
  const period = z.enum(Object.keys(BING_PERIODS)).optional().describe("Last 7d, 28d (default), 90d or 6m");
  const limit = z.number().int().min(1).max(BING_API_LIMITS.rows).optional().describe("Rows, default 100");
  const query = (input) =>
    new URLSearchParams(Object.entries(input).filter(([, value]) => value !== undefined && value !== ""));
  const readTool = (name, title, description, path, handler, shape) =>
    server.registerTool(
      name,
      {
        title,
        annotations: { title, ...READ_ONLY_WEB },
        description: `${description}${BING_NOTE}`,
        inputSchema: z.object(shape)
      },
      (input) => call(`${path}?${query(input)}`, handler)
    );
  const postTool = (name, title, description, path, handler, shape, hints = WRITE_WEB) =>
    server.registerTool(
      name,
      {
        title,
        annotations: { title, ...hints },
        description: `${description}${BING_NOTE}`,
        inputSchema: z.object(shape)
      },
      (input) => call(path, handler, { method: "POST", body: input })
    );

  readTool(
    "bing_list_sites",
    "List Bing Webmaster sites",
    "List the verified sites in the user's Bing Webmaster Tools, with the names the other Bing tools take. Use it first, to find the site for the other bing_ tools. Example: 'which sites are in my Bing Webmaster Tools?'.",
    "/v1/bing/sites",
    apiBingSites,
    {}
  );
  readTool(
    "bing_queries",
    "Bing search queries",
    "Bing search queries for a site with clicks, impressions, ctr and average position, best first. Use it when the user asks what people search on Bing to find them. Example: 'top Bing queries last month'.",
    "/v1/bing/queries",
    apiBingQueries,
    { site, period, limit }
  );
  readTool(
    "bing_pages",
    "Bing top pages",
    "Pages of a site in Bing search with clicks, impressions, ctr and average position, best first. Use it when the user asks which pages get Bing traffic. Example: 'my best pages on Bing'.",
    "/v1/bing/pages",
    apiBingPages,
    { site, period, limit }
  );
  readTool(
    "bing_traffic",
    "Bing clicks and impressions by day",
    "Daily Bing clicks and impressions for a site, with totals for the period. Use it when the user asks how Bing traffic changed over time. Example: 'Bing clicks by day'.",
    "/v1/bing/traffic",
    apiBingTraffic,
    { site, period }
  );
  readTool(
    "bing_crawl_issues",
    "Bing crawl problems",
    "Pages Bing could not crawl or index (redirects, 4xx, 5xx, blocked by robots.txt, DNS, timeouts, malware), counted by type with the worst URLs first, plus pages in Bing's index and last week's crawl numbers. Use it when the user asks what Bing can't crawl. Example: 'any Bing crawl errors?'.",
    "/v1/bing/crawl-issues",
    apiBingCrawlIssues,
    { site, limit }
  );
  readTool(
    "bing_list_sitemaps",
    "List Bing sitemaps",
    "Sitemaps and feeds Bing knows for a site, with status, URL count, submit and last crawl dates. Use it when the user asks whether Bing read their sitemap. Example: 'is my sitemap in Bing?'.",
    "/v1/bing/sitemaps",
    apiBingSitemaps,
    { site }
  );
  postTool(
    "bing_inspect_url",
    "Inspect a URL in Bing",
    "Bing's record of one URL: HTTP status, last crawl, discovery date, size, links and child URLs. Use it when the user asks whether Bing indexed a page.",
    "/v1/bing/url-info",
    apiBingUrlInfo,
    {
      site,
      url: z.string().describe("Full URL on the site, like https://example.com/pricing")
    },
    READ_ONLY_WEB
  );
  postTool(
    "bing_submit_urls",
    "Submit URLs to Bing",
    `Ask Bing to crawl up to ${BING_API_LIMITS.submitBatch} URLs of the site now. Checks the site's daily quota first and returns what is left. Use it after pages change, so Bing recrawls them. Example: 'tell Bing about my new pricing page'.`,
    "/v1/bing/submit-urls",
    apiBingSubmitUrls,
    {
      site,
      urls: z.array(z.string()).min(1).max(BING_API_LIMITS.submitBatch).describe("Full URLs on the site")
    }
  );
  postTool(
    "bing_submit_sitemap",
    "Submit a sitemap to Bing",
    "Submit a sitemap or feed URL of the site to Bing. Use it after a new or moved sitemap goes live.",
    "/v1/bing/sitemaps",
    apiBingSubmitSitemap,
    {
      site,
      sitemap: z.string().describe("Sitemap URL on the site, like https://example.com/sitemap.xml")
    }
  );
  postTool(
    "bing_ai_citations",
    "Read a Bing AI Performance export",
    "Bing's API has no AI citations data, so pass the CSV the user exports from Bing Webmaster Tools, AI Performance (grounding queries or pages). Returns how often Copilot and Bing AI cited the site, by query and page. Use it when the user asks whether Copilot or Bing AI answers cite them. Example: 'is Copilot citing my site?'.",
    "/v1/bing/ai-citations",
    apiBingAiCitations,
    {
      site,
      csv: z.string().describe("The exported CSV text")
    },
    READ_ONLY_WEB
  );
}

export function promptListing() {
  return PROMPT_LIBRARY.map(({ name, title, description, argument }) => ({
    name,
    title,
    description,
    arguments: [{ name: argument.name, description: argument.description, required: true }]
  }));
}

function registerPrompts(server) {
  for (const prompt of PROMPT_LIBRARY) {
    server.registerPrompt(
      prompt.name,
      {
        title: prompt.title,
        description: prompt.description,
        argsSchema: z.object({ [prompt.argument.name]: z.string().max(300).describe(prompt.argument.description) })
      },
      (args) => ({
        messages: [
          {
            role: "user",
            content: { type: "text", text: prompt.template(String(args[prompt.argument.name] || "").slice(0, 300)) }
          }
        ]
      })
    );
  }
}

function registerSearchConsoleTools(server, call, env = {}) {
  server.registerTool(
    "gsc_list_properties",
    {
      title: "List Search Console properties",
      annotations: { title: "List Search Console properties", ...READ_ONLY_WEB },
      description: `List the Search Console properties in the user's connected Google account, with the property names the other Search Console tools take. Use it first, to find the property for the other gsc_ tools. Verified Instagram, TikTok, X and YouTube accounts come back with kind platform. Example: 'which Search Console sites can you see?'.${PAID_NOTE}`,
      inputSchema: z.object({})
    },
    () => call("/v1/search-console/properties", apiGscProperties)
  );

  server.registerTool(
    "gsc_opportunities",
    {
      title: "Find Search Console opportunities",
      annotations: { title: "Find Search Console opportunities", ...READ_ONLY_WEB },
      description: `One call for the whole Search Console playbook on a property: striking-distance pages (position 5-20), CTR leaks below position floors, breakout and AI fan-out queries, comparison and alternatives searches, unanswered question searches, cannibalization (90 days), pages that lost all impressions, unindexed pages from URL Inspection, and sitemap errors. Use it when the user asks for quick wins from Search Console.${PAID_NOTE}`,
      inputSchema: z.object({ site: siteParam })
    },
    ({ site }) =>
      call(`/v1/search-console/opportunities?${new URLSearchParams(site ? { site } : {})}`, apiGscOpportunities)
  );

  server.registerTool(
    "gsc_comparison_queries",
    {
      title: "Find comparison and alternatives searches",
      annotations: { title: "Find comparison and alternatives searches", ...READ_ONLY_WEB },
      description: `Buyer-intent searches your site already shows for (vs, versus, compare, alternatives, competitors, instead of, better than, switch from), sorted by impressions, kept when at position 4-20 or many impressions with few clicks. Each says whether to update the ranking page or create a dedicated comparison page (action, suggestedPath).${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        period: z
          .enum(Object.keys(GSC_PERIODS))
          .optional()
          .describe("Date range, 7d, 28d, 90d, 12m or 16m; defaults to 28d")
      })
    },
    ({ site, period }) =>
      call(
        `/v1/search-console/intent?${new URLSearchParams({ kind: "comparison", ...(site ? { site } : {}), ...(period ? { period } : {}) })}`,
        apiGscIntent
      )
  );

  server.registerTool(
    "gsc_question_queries",
    {
      title: "Find unanswered question searches",
      annotations: { title: "Find unanswered question searches", ...READ_ONLY_WEB },
      description: `Question searches (who, what, when, where, why, how, which, can, does, is...) your pages appear for with high impressions and few clicks, with the ranking page and a ready heading to add as an H2 or FAQ with a direct answer. Use it when the user wants questions to answer in content or FAQs.${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        period: z
          .enum(Object.keys(GSC_PERIODS))
          .optional()
          .describe("Date range, 7d, 28d, 90d, 12m or 16m; defaults to 28d")
      })
    },
    ({ site, period }) =>
      call(
        `/v1/search-console/intent?${new URLSearchParams({ kind: "question", ...(site ? { site } : {}), ...(period ? { period } : {}) })}`,
        apiGscIntent
      )
  );

  server.registerTool(
    "gsc_query",
    {
      title: "Query Search Console",
      annotations: { title: "Query Search Console", ...READ_ONLY_WEB },
      description: `Search Analytics rows (clicks, impressions, ctr, position) for any dimensions and date range, up to ${GSC_MAX_ROWS} rows per call; when next_offset comes back, call again with offset to get the rest. Use it when the user asks a custom Search Console question that the other gsc_ tools don't cover.${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        period: z
          .enum(GSC_QUERY_PERIODS)
          .optional()
          .describe(
            "Last 24h (hourly data, adds an hour dimension), 7d, 28d (default), 90d, 12m or 16m, ending at Google's latest data"
          ),
        startDate: z.string().optional().describe("YYYY-MM-DD; use with endDate instead of period"),
        endDate: z.string().optional().describe("Last day, YYYY-MM-DD; use with startDate"),
        dimensions: z
          .array(z.enum(GSC_DIMENSIONS))
          .max(4)
          .optional()
          .describe('Default ["query"]. Like ["query","page"]'),
        filters: z
          .array(
            z.object({
              dimension: z.enum(GSC_FILTER_DIMENSIONS),
              operator: z
                .enum(["contains", "equals", "notContains", "notEquals", "includingRegex", "excludingRegex"])
                .optional(),
              expression: z.string()
            })
          )
          .max(10)
          .optional()
          .describe(
            'Like [{"dimension":"page","operator":"contains","expression":"/blog/"}]. Brand split: {"dimension":"brandedClassification","expression":"NON_BRANDED"} (equals only, not with a query filter)'
          ),
        filterLists: z
          .array(
            z.object({
              dimension: z.enum(GSC_FILTER_LIST_DIMENSIONS),
              expressions: z.array(z.string()).min(1).max(100)
            })
          )
          .max(GSC_FILTER_LIST_DIMENSIONS.length)
          .optional()
          .describe(
            'Match any of several values: [{"dimension":"country","expressions":["deu","aut"]},{"dimension":"device","expressions":["MOBILE","TABLET"]}]'
          ),
        searchType: z
          .enum(GSC_SEARCH_TYPES)
          .optional()
          .describe("webMultimodal is Google Lens, Circle to Search and image uploads; it has no query text"),
        scope: z
          .enum(GSC_SCOPES)
          .optional()
          .describe(
            "generativeAi: only clicks and impressions in Google's AI Overviews and AI Mode (together), from 18 May 2026. No query dimension or position; searchType web, webMultimodal or discover. Default overall"
          ),
        limit: z.number().int().min(1).max(GSC_MAX_ROWS).optional().describe("Rows, default 500"),
        offset: z.number().int().min(0).optional().describe("Row to start from; pass next_offset from the last call")
      })
    },
    (input) => call("/v1/search-console/query", apiGscQuery, { method: "POST", body: input })
  );

  server.registerTool(
    "gsc_inspect_url",
    {
      title: "Inspect URLs in Search Console",
      annotations: { title: "Inspect URLs in Search Console", ...READ_ONLY_WEB },
      description: `Google's URL Inspection for up to ${GSC_MAX_INSPECT} URLs: indexed or not and why, coverage state, robots.txt, user vs Google canonical, last crawl, sitemaps and rich result issues. Use it when the user asks whether a page is indexed or why not.${PAID_NOTE}`,
      inputSchema: z.object({
        site: siteParam,
        urls: z
          .array(z.string())
          .min(1)
          .max(GSC_MAX_INSPECT)
          .describe("Full URLs on the property, like https://example.com/pricing")
      })
    },
    (input) => call("/v1/search-console/inspect", apiGscInspect, { method: "POST", body: input })
  );

  server.registerTool(
    "gsc_list_sitemaps",
    {
      title: "List Search Console sitemaps",
      annotations: { title: "List Search Console sitemaps", ...READ_ONLY_WEB },
      description: `Submitted sitemaps with submitted and indexed counts, warnings, errors and last download. Use it when the user asks whether their sitemap was read or has errors.${PAID_NOTE}`,
      inputSchema: z.object({ site: siteParam })
    },
    ({ site }) => call(`/v1/search-console/sitemaps?${new URLSearchParams(site ? { site } : {})}`, apiGscSitemaps)
  );

  server.registerTool(
    "gsc_submit_sitemap",
    {
      title: "Submit a sitemap to Google",
      annotations: { title: "Submit a sitemap to Google", ...WRITE_WEB },
      description: sitemapScopeReady(env)
        ? "Submit a sitemap URL of the property to Google Search Console. Needs the optional sitemap permission on the user's Google connection; without it the error says how to add it. Use it after a new or moved sitemap goes live. Returns whether Google accepted the submission. Needs a Fix Pack, Pro or Agency Workspace."
        : "Not switched on for this service yet: every call returns the GOOGLE_SITEMAP_SCOPE error, so use it only to confirm that. Ask the user to submit the sitemap in Search Console, or use bing_submit_sitemap for Bing.",
      inputSchema: z.object({
        site: siteParam,
        sitemap: z.string().describe("Sitemap URL on the property, like https://example.com/sitemap.xml")
      })
    },
    (input) => call("/v1/search-console/sitemaps", apiGscSubmitSitemap, { method: "POST", body: input })
  );

  const noteSite = z.string().describe("The site's domain, like example.com");
  const notesPath = (site) => `/v1/sites/${encodeURIComponent(site)}/notes`;

  const settingsPath = (site) => `/v1/sites/${encodeURIComponent(site)}/settings`;

  server.registerTool(
    "list_sites",
    {
      title: "List your sites",
      annotations: { title: "List your sites", ...READ_ONLY },
      description:
        "Every site on the account with its verification status (pending or verified), how it was verified and, for pending sites, the DNS record, meta tag or file that verifies it. Use it first to find a site's domain for the other site tools. Returns one row per site. Example: call with no inputs.",
      inputSchema: z.object({})
    },
    () => call("/v1/projects", apiListProjects)
  );

  server.registerTool(
    "add_site",
    {
      title: "Add a site to the account",
      annotations: {
        title: "Add a site to the account",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Adds a site to the account (within the plan's site limit) and returns its id and how to verify it: a DNS TXT record, a meta tag or a file. Give the owner those instructions, or add the meta tag or file yourself when you work in the site's code, then call verify_site. Adding a site that is already there returns it unchanged. Returns the site. Example: host 'example.com'.",
      inputSchema: z.object({ host: z.string().max(500).describe("The site's domain or URL, like example.com") })
    },
    ({ host }) => call("/v1/projects", apiCreateProject, { method: "POST", body: { host } })
  );

  server.registerTool(
    "verify_site",
    {
      title: "Check a site's verification now",
      annotations: {
        title: "Check a site's verification now",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true
      },
      description:
        "Looks for the site's DNS record, meta tag and file right now. Returns verified true and the site once one is found, or verified false with what is still missing. Audits, weekly checks and Search Console tools need a verified site. Use it after add_site and after the record or tag is live. Example: site_id from add_site or list_sites.",
      inputSchema: z.object({ site_id: z.string().uuid().describe("The site id from add_site or list_sites") })
    },
    ({ site_id }) =>
      call(`/v1/projects/${encodeURIComponent(site_id)}/verify`, apiVerifySite, { method: "POST", body: {} })
  );

  server.registerTool(
    "remove_site",
    {
      title: "Remove a site from the account",
      annotations: {
        title: "Remove a site from the account",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Removes a site from the account, the same as Remove in the app: its weekly checks, rank checks, AI visibility runs and other scheduled work stop at once and its place in the plan's site limit is freed. Kept reports stay readable. Confirm with the owner first by naming the domain, and pass confirm_host set to that domain. Returns the host and how much scheduled work stopped. Example: site_id from list_sites.",
      inputSchema: z.object({
        site_id: z.string().uuid().describe("The site id from list_sites"),
        confirm_host: z.string().max(500).describe("The site's domain, as the owner confirmed it, like example.com")
      })
    },
    ({ site_id, confirm_host }) =>
      call(
        `/v1/projects/${encodeURIComponent(site_id)}?confirm_host=${encodeURIComponent(confirm_host)}`,
        apiRemoveSite,
        { method: "DELETE" }
      )
  );

  server.registerTool(
    "get_usage",
    {
      title: "API usage and data allowance",
      annotations: { title: "API usage and data allowance", ...READ_ONLY },
      description:
        "How many API units this key used this month, its monthly cap and what is left, and how much of the plan's monthly data allowance for paid lookups (keywords, backlinks, AI answers) is spent, in US dollars, with data_allowance.by_feature listing what used it this month (AI answers, rank checks, research, competitor ads, AI drafts and so on). Use it before a long batch of paid lookups, or when a tool says a limit was reached. Returns key and data_allowance. Example: call with no inputs.",
      inputSchema: z.object({})
    },
    () => call("/v1/usage", apiGetUsage)
  );

  server.registerTool(
    "get_site_settings",
    {
      title: "Get a site's settings",
      annotations: { title: "Get a site's settings", ...READ_ONLY },
      description:
        "One site's settings and live state: verification, the weekly check (on or off, every 7, 14 or 30 days, pages per crawl, next and last run), uptime status and when it went down, domain and certificate expiry, custom page segments, and how many weekly checks the plan has left. Use it before update_site_settings. Returns the settings object. Example: site 'example.com'.",
      inputSchema: z.object({ site: noteSite })
    },
    ({ site }) => call(settingsPath(site), apiGetSiteSettings)
  );

  server.registerTool(
    "update_site_settings",
    {
      title: "Change a site's settings",
      annotations: {
        title: "Change a site's settings",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Turn a site's weekly check (and its uptime checks) on or off, change how often it runs and how many pages it crawls, or replace its page segments. Send only what changes. An empty segments list goes back to automatic segments. Returns the same settings as get_site_settings. Use it when the user asks to change how a site is checked, like its weekly check.",
      inputSchema: z.object({
        site: noteSite,
        weekly_check: z
          .object({
            enabled: z
              .boolean()
              .optional()
              .describe("true turns weekly checks and uptime checks on, false pauses them"),
            interval_days: z
              .union([z.literal(7), z.literal(14), z.literal(30)])
              .optional()
              .describe("Days between checks"),
            max_pages: z.number().int().min(1).optional().describe("Pages to crawl each run, capped by the plan")
          })
          .optional()
          .describe("Weekly check settings; send only the fields that change"),
        segments: z
          .array(z.object({ name: z.string().max(40), pattern: z.string().max(200) }))
          .max(20)
          .optional()
          .describe('Named URL patterns such as { name: "Blog", pattern: "/blog/" }; * matches anything')
      })
    },
    ({ site, weekly_check, segments }) =>
      call(settingsPath(site), apiUpdateSiteSettings, {
        method: "PATCH",
        body: { ...(weekly_check ? { weekly_check } : {}), ...(segments ? { segments } : {}) }
      })
  );

  server.registerTool(
    "list_site_notes",
    {
      title: "List chart notes for a site",
      annotations: { title: "List chart notes for a site", ...READ_ONLY },
      description:
        "Dated notes that explain traffic and score changes on a site: Google core, spam and helpful content updates with their official source, audits run, fixes applied in the CMS, fix pull requests, delivered Fix Packs and the owner's own notes. Optional from/to (YYYY-MM-DD) limit the dates. Use it when the user asks why traffic or the score changed on a date. Returns notes newest first. Example: from '2026-11-01'.",
      inputSchema: z.object({
        site: noteSite,
        from: z.string().optional().describe("First day, YYYY-MM-DD"),
        to: z.string().optional().describe("Last day, YYYY-MM-DD")
      })
    },
    ({ site, from, to }) =>
      call(
        `${notesPath(site)}?${new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) })}`,
        apiGetSiteNotes
      )
  );

  server.registerTool(
    "add_site_note",
    {
      title: "Add a chart note",
      annotations: {
        title: "Add a chart note",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      description:
        'Add a dated note to a site\'s trend charts, like "Launched the new homepage" or "Moved to a new CMS". Shows as a marker on the Search Console and score charts. Use it when the user wants a dated note on the site\'s history, like a launch or a redesign.',
      inputSchema: z.object({
        site: noteSite,
        day: z.string().describe("The date it happened, YYYY-MM-DD"),
        text: z.string().max(200).describe("What happened, in a short sentence")
      })
    },
    ({ site, day, text }) => call(notesPath(site), apiPostSiteNote, { method: "POST", body: { day, text } })
  );

  server.registerTool(
    "delete_site_note",
    {
      title: "Delete a chart note",
      annotations: {
        title: "Delete a chart note",
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      description:
        "Delete one of the owner's own notes by the id list_site_notes returned. Google updates and events can't be deleted. Use it only when the user asks to remove their own note. Returns ok. Example: note_id from list_site_notes.",
      inputSchema: z.object({ site: noteSite, note_id: z.string().describe("The note's id") })
    },
    ({ site, note_id }) =>
      call(`${notesPath(site)}/${encodeURIComponent(note_id)}`, apiRemoveSiteNote, { method: "DELETE" })
  );
}

const serve = (request, env, ctx, readOnly = false, cms = undefined) =>
  createMcpHandler(() => createServer(request, env, ctx, readOnly, cms)).fetch(request);

export async function mcpEndpoint(request, env, ctx) {
  if (request.method === "OPTIONS") return serve(request, env, ctx);
  if (!/^bearer\s+\S/i.test(request.headers.get("authorization") || "")) return mcpUnauthorized(request);
  const access = await apiAccessStatus(request, env);
  if (!access.ok) {
    if (access.status === 401) return mcpUnauthorized(request, access.error);
    const refused = apiAccessResponse(access);
    refused.headers.set("access-control-allow-origin", "*");
    return refused;
  }
  return serve(request, env, ctx, Boolean(access.readOnly), access.cms);
}

async function listedTools(request, env, ctx) {
  const listRequest = new Request(new URL("/mcp", request.url), {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} })
  });
  const text = await (await serve(listRequest, env, ctx)).text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  return JSON.parse(data || text).result.tools;
}

export async function mcpServerCard(request, env, ctx) {
  const tools = await listedTools(request, env, ctx);
  const response = json({
    serverInfo: { name: "SEO Fix Kit", version: VERSION },
    authentication: { required: true, schemes: ["oauth2", "bearer"] },
    tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({
      name,
      title,
      description,
      inputSchema,
      annotations
    })),
    resources: [],
    prompts: promptListing()
  });
  response.headers.set("cache-control", "public, max-age=3600");
  response.headers.set("access-control-allow-origin", "*");
  return response;
}
