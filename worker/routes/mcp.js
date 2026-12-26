import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { VERSION } from "../../shared/audit-engine.js";
import { json } from "../lib/http.js";
import { apiAccessResponse, apiAccessStatus } from "../lib/auth.js";
import { READ_ONLY_KEY_NOTE, readOnlyKeyKeepsTool } from "../../shared/read-only-keys.js";
import { CMS_READ_TOOLS, CMS_WRITE_TOOLS } from "../../shared/cms-scopes.js";
import { withCoverage } from "../lib/answer-coverage.js";
import { registerAgencyTools } from "./mcp-agency.js";
import { SOCIAL_LEAD_TOOLS, keepsTool, selectedToolsets } from "../lib/mcp-toolsets.js";
import { SOCIAL_LEADS_ENABLED } from "../../shared/feature-switches.js";
import { mcpUnauthorized } from "./mcp-oauth.js";
import { forwardedRequest, toolResult, readOnlyVariant } from "./mcp/tool-kit.js";
import { registerAiTrafficTools } from "./mcp/ai-traffic-tools.js";
import { registerAiVisibilityTools } from "./mcp/ai-visibility-tools.js";
import { registerBingTools } from "./mcp/bing-tools.js";
import { registerSearchConsoleTools } from "./mcp/search-console-tools.js";
import { promptListing, registerPrompts } from "./mcp/prompts.js";
import { registerAuditTools } from "./mcp/audit-tools.js";
import { registerAdsTools } from "./mcp/ads-tools.js";
import { registerSiteChangeTools } from "./mcp/site-change-tools.js";
import { registerLocalTools } from "./mcp/local-tools.js";
import { registerAmazonAndAdDraftTools } from "./mcp/amazon-and-ad-draft-tools.js";
import { registerLinkTools } from "./mcp/link-tools.js";
import { registerPostAndLeadTools } from "./mcp/post-and-lead-tools.js";
import { registerSerpAndTagTools } from "./mcp/serp-and-tag-tools.js";
import { registerKeywordDataTools } from "./mcp/keyword-data-tools.js";
import { registerRankSettingsTools } from "./mcp/rank-settings-tools.js";
import { registerRankAlertTools } from "./mcp/rank-alert-tools.js";
import { registerContentTools } from "./mcp/content-tools.js";

/** @typedef {McpServer["registerTool"]} RegisterTool */
/** @typedef {Parameters<RegisterTool>} RegisterToolArgs The raw-shape overload's arguments, which every wrapper below passes through unchanged */
/** @typedef {{ method?: string, body?: unknown }} CallOptions */
/** @typedef {Awaited<ReturnType<typeof toolResult>>} ToolAnswer */
/** @typedef {(request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>} ToolHandler */
/** @typedef {(request: Request, env: Env, params: Record<string, string>, ctx: ExecutionContext) => Promise<Response>} ToolHandlerWithParams */
/** @typedef {(request: Request, env: Env, params: Record<string, string>, origin: string, ctx: ExecutionContext) => Promise<Response>} AgencyToolHandler */
/** @typedef {{ name: string, title?: string, description?: string, inputSchema?: unknown, annotations?: unknown }} ListedTool A tool as tools/list describes it */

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
Agency (Agency Workspace): list_clients, compare_clients, update_client, get_client_log, add_work_log, set_client_report, share_report, get_client_summary, draft_client_summary, publish_client_summary (show the text first; confirm only after the user approves; send emails it), send_client_report (confirm), find_leads, start_prospects, list_prospects, create_proposal, list_proposals, revoke_proposal, list_portal_users, invite_portal_user (confirm), remove_portal_user, create_intake_link, revoke_intake_link and revoke_share.
Local: get_local_grid (Maps rank grid, share of voice, review velocity, Business Profile performance), get_reviews, draft_review_replies, get_review_topics, run_review_topics, post_review_reply, schedule_gbp_post, get_gbp_edit_preview, apply_gbp_edit, undo_gbp_edit, get_review_requests, send_review_requests and set_review_source. Show the owner every reply, post, profile edit and review request batch and get their go-ahead before posting, applying or sending.`;

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx @param {boolean} [readOnly] @param {{ read: boolean, write: boolean }} [cms] */
function createServer(request, env, ctx, readOnly = false, cms = { read: true, write: true }) {
  const server = new McpServer(
    { name: "seofixkit", title: "SEO Fix Kit", version: VERSION },
    { instructions: readOnly ? `${READ_ONLY_KEY_NOTE}\n\n${MCP_INSTRUCTIONS}` : MCP_INSTRUCTIONS }
  );
  if (readOnly) {
    const register = server.registerTool.bind(server);
    server.registerTool =
      /** @type {RegisterTool} a tool left out registers nothing and returns undefined, which no caller reads */ (
        (
          /** @type {RegisterToolArgs[0]} */ name,
          /** @type {RegisterToolArgs[1]} */ config,
          /** @type {RegisterToolArgs[2]} */ run
        ) => (readOnlyKeyKeepsTool(name, config) ? register(name, readOnlyVariant(name, config), run) : undefined)
      );
  }
  if (!cms.read || !cms.write) {
    const register = server.registerTool.bind(server);
    server.registerTool =
      /** @type {RegisterTool} a tool left out registers nothing and returns undefined, which no caller reads */ (
        (
          /** @type {RegisterToolArgs[0]} */ name,
          /** @type {RegisterToolArgs[1]} */ config,
          /** @type {RegisterToolArgs[2]} */ run
        ) =>
          (!cms.write && CMS_WRITE_TOOLS.has(name)) || (!cms.read && CMS_READ_TOOLS.has(name))
            ? undefined
            : register(name, config, run)
      );
  }
  if (!SOCIAL_LEADS_ENABLED) {
    const register = server.registerTool.bind(server);
    server.registerTool =
      /** @type {RegisterTool} a tool left out registers nothing and returns undefined, which no caller reads */ (
        (
          /** @type {RegisterToolArgs[0]} */ name,
          /** @type {RegisterToolArgs[1]} */ config,
          /** @type {RegisterToolArgs[2]} */ run
        ) => (SOCIAL_LEAD_TOOLS.includes(name) ? undefined : register(name, config, run))
      );
  }
  const toolsets = selectedToolsets(new URL(request.url).searchParams.get("toolsets"));
  if (toolsets) {
    const register = server.registerTool.bind(server);
    server.registerTool =
      /** @type {RegisterTool} a tool left out registers nothing and returns undefined, which no caller reads */ (
        (
          /** @type {RegisterToolArgs[0]} */ name,
          /** @type {RegisterToolArgs[1]} */ config,
          /** @type {RegisterToolArgs[2]} */ run
        ) => (keepsTool(toolsets, name) ? register(name, config, run) : undefined)
      );
  }
  /** @param {string} path @param {CallOptions} [options] */
  const cover = (path, options) => (/** @type {unknown} */ body) =>
    withCoverage(env, request, path, body, options?.method || "GET");
  /** @param {string} path @param {ToolHandler} handler @param {CallOptions} [options] */
  const call = (path, handler, options) =>
    handler(forwardedRequest(request, path, options), env, ctx).then((response) =>
      toolResult(response, cover(path, options))
    );
  /** @param {string} path @param {ToolHandlerWithParams} handler @param {Record<string, string>} params @param {CallOptions} [options] */
  const callWith = (path, handler, params, options) =>
    handler(forwardedRequest(request, path, options), env, params, ctx).then((response) =>
      toolResult(response, cover(path, options))
    );

  registerAuditTools(server, { call });
  registerAdsTools(server, { call });
  registerSiteChangeTools(server, { call, callWith });
  registerLocalTools(server, { call });
  registerAmazonAndAdDraftTools(server, { call });
  registerLinkTools(server, { call });
  registerPostAndLeadTools(server, { call });
  registerSerpAndTagTools(server, { call });
  registerKeywordDataTools(server, { call });
  registerRankSettingsTools(server, { call });
  registerAiTrafficTools(server, call);
  registerRankAlertTools(server, { call });
  registerContentTools(server, { call });
  registerSearchConsoleTools(server, call, env);
  registerBingTools(server, call);
  registerAiVisibilityTools(server, call);
  registerAgencyTools(
    server,
    (
      /** @type {string} */ path,
      /** @type {AgencyToolHandler} */ handler,
      /** @type {Record<string, string>} */ params,
      /** @type {CallOptions | undefined} */ options
    ) =>
      handler(forwardedRequest(request, path, options), env, params, new URL(request.url).origin, ctx).then(
        (response) => toolResult(response, cover(path, options))
      )
  );
  registerPrompts(server);
  return server;
}

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx @param {boolean} [readOnly] @param {{ read: boolean, write: boolean }} [cms] the API key's CMS scopes */
const serve = (request, env, ctx, readOnly = false, cms = undefined) =>
  createMcpHandler(() => createServer(request, env, ctx, readOnly, cms)).fetch(request);

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx */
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

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx @returns {Promise<ListedTool[]>} */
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

/** @param {Request} request @param {Env} env @param {ExecutionContext} ctx */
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
