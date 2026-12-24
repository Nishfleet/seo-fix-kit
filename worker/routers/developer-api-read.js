import { badgeRoute, lazy, paramRoute, route } from "../lib/route-kit.js";

const agentDeskRoutes = () => import("../routes/agent-desk.js");
const load_agency_api = () => import("../routes/agency-api.js");
const load_ai_fix_verdict = () => import("../routes/ai-fix-verdict.js");
const load_ai_search_performance = () => import("../routes/ai-search-performance.js");
const load_ai_traffic_api = () => import("../routes/ai-traffic-api.js");
const load_ai_visibility = () => import("../routes/ai-visibility.js");
const load_amazon_search = () => import("../routes/amazon-search.js");
const load_bing_api = () => import("../routes/bing-api.js");
const load_clarity = () => import("../routes/clarity.js");
const load_cms_fixes = () => import("../routes/cms-fixes.js");
const load_competitor_playbook = () => import("../routes/competitor-playbook.js");
const load_content_inventory = () => import("../routes/content-inventory.js");
const load_content_score = () => import("../routes/content-score.js");
const load_data_assets = () => import("../routes/data-assets.js");
const load_developer_api = () => import("../routes/developer-api.js");
const load_do_not_contact = () => import("../routes/do-not-contact.js");
const load_editor_ai_visibility = () => import("../routes/editor-ai-visibility.js");
const load_email_preferences = () => import("../routes/email-preferences.js");
const load_gbp_edits = () => import("../routes/gbp-edits.js");
const load_gbp_posts = () => import("../routes/gbp-posts.js");
const load_keyword_trends = () => import("../routes/keyword-trends.js");
const load_large_crawls = () => import("../routes/large-crawls.js");
const load_link_opportunities = () => import("../routes/link-opportunities.js");
const load_local_baseline = () => import("../routes/local-baseline.js");
const load_local_report = () => import("../routes/local-report.js");
const load_post_stack = () => import("../routes/post-stack.js");
const load_power_links = () => import("../routes/power-links.js");
const load_rank_depth = () => import("../routes/rank-depth.js");
const load_rank_devices = () => import("../routes/rank-devices.js");
const load_rank_keywords = () => import("../routes/rank-keywords.js");
const load_redirects = () => import("../routes/redirects.js");
const load_review_replies = () => import("../routes/review-replies.js");
const load_review_requests = () => import("../routes/review-requests.js");
const load_review_sources = () => import("../routes/review-sources.js");
const load_search_console_api = () => import("../routes/search-console-api.js");
const load_serp_insights = () => import("../routes/serp-insights.js");
const load_site_notes = () => import("../routes/site-notes.js");
const load_site_profile = () => import("../routes/site-profile.js");
const load_site_segments = () => import("../routes/site-segments.js");
const load_site_settings = () => import("../routes/site-settings.js");
const load_social_leads = () => import("../routes/social-leads.js");
const load_webhook_deliveries = () => import("../routes/webhook-deliveries.js");

const ROUTES = [
  ["get", "/v1/ai-visibility/sites", route, lazy(load_ai_visibility, "getAiVisibility")],
  ["get", "/v1/ai-visibility/sites/:id", route, lazy(load_ai_visibility, "getAiVisibilitySite")],
  ["get", "/v1/ai-visibility/sites/:id/trend", route, lazy(load_ai_visibility, "getAiVisibilityTrend")],
  ["get", "/v1/ai-visibility/sites/:id/ideas", route, lazy(load_ai_visibility, "getAiVisibilityIdeas")],
  ["get", "/v1/ai-visibility/sites/:id/follow-ups", route, lazy(load_ai_visibility, "getAiFollowUps")],
  ["get", "/v1/ai-visibility/sites/:id/topics", route, lazy(load_ai_visibility, "getAiVisibilityTopics")],
  ["get", "/v1/ai-visibility/sites/:id/consensus", route, lazy(load_ai_visibility, "getAiVisibilityConsensus")],
  ["get", "/v1/ai-visibility/sites/:id/sentiment", route, lazy(load_ai_visibility, "getAiVisibilitySentiment")],
  ["get", "/v1/ai-visibility/sites/:id/answers.csv", route, lazy(load_ai_visibility, "getAiVisibilityAnswersCsv")],
  ["get", "/v1/ai-visibility/sites/:id/cited-sources", route, lazy(load_ai_visibility, "getAiVisibilityCitedSources")],
  ["get", "/v1/search-console/properties", route, lazy(load_search_console_api, "apiGscProperties")],
  ["get", "/v1/search-console/sitemaps", route, lazy(load_search_console_api, "apiGscSitemaps")],
  ["get", "/v1/search-console/opportunities", route, lazy(load_search_console_api, "apiGscOpportunities")],
  ["get", "/v1/search-console/intent", route, lazy(load_search_console_api, "apiGscIntent")],
  ["get", "/v1/bing/sites", route, lazy(load_bing_api, "apiBingSites")],
  ["get", "/v1/bing/queries", route, lazy(load_bing_api, "apiBingQueries")],
  ["get", "/v1/bing/pages", route, lazy(load_bing_api, "apiBingPages")],
  ["get", "/v1/bing/traffic", route, lazy(load_bing_api, "apiBingTraffic")],
  ["get", "/v1/bing/crawl-issues", route, lazy(load_bing_api, "apiBingCrawlIssues")],
  ["get", "/v1/bing/sitemaps", route, lazy(load_bing_api, "apiBingSitemaps")],
  ["get", "/v1/content-ai-visibility", route, lazy(load_editor_ai_visibility, "apiGetEditorAiVisibility")],
  ["get", "/v1/content-briefs", route, lazy(load_content_score, "apiListContentBriefs")],
  ["get", "/v1/content-briefs/:id", route, lazy(load_content_score, "apiGetContentBrief")],
  ["get", "/v1/content-briefs/:id/drafts", route, lazy(load_content_score, "apiContentDraftHistory")],
  ["get", "/v1/usage", route, lazy(load_developer_api, "apiGetUsage")],
  ["get", "/v1/link-alerts", route, lazy(load_email_preferences, "apiGetLinkAlerts")],
  ["get", "/v1/projects", route, lazy(load_developer_api, "apiListProjects")],
  ["get", "/v1/links", route, lazy(load_developer_api, "apiLinkProfile")],
  ["get", "/v1/sites/:host/notes", route, lazy(load_site_notes, "apiGetSiteNotes")],
  ["get", "/v1/sites/:host/ai-fix-verdicts", route, lazy(load_ai_fix_verdict, "apiGetAiFixVerdicts")],
  [
    "get",
    "/v1/sites/:host/ai-search-performance",
    route,
    lazy(load_ai_search_performance, "apiGetAiSearchPerformance")
  ],
  ["get", "/v1/sites/:host/ai-crawlers", route, lazy(load_ai_traffic_api, "apiGetAiCrawlers")],
  ["get", "/v1/sites/:host/agent-desk", route, lazy(agentDeskRoutes, "apiGetAgentDesk")],
  ["get", "/v1/sites/:host/ai-referrals", route, lazy(load_ai_traffic_api, "apiGetAiReferrals")],
  ["get", "/v1/sites/:host/clarity", route, lazy(load_clarity, "apiGetClarity")],
  ["get", "/v1/sites/:host/segments", route, lazy(load_site_segments, "apiGetSiteSegments")],
  ["get", "/v1/sites/:host/profile", route, lazy(load_site_profile, "apiGetSiteProfile")],
  ["get", "/v1/sites/:host/settings", route, lazy(load_site_settings, "apiGetSiteSettings")],
  ["get", "/v1/audits", route, lazy(load_developer_api, "apiListAudits")],
  ["get", "/v1/looker/audits", route, lazy(load_developer_api, "apiLookerAudits")],
  ["get", "/v1/looker/ai-visibility", route, lazy(load_developer_api, "apiLookerAiVisibility")],
  ["get", "/v1/looker/ai-traffic", route, lazy(load_developer_api, "apiLookerAiTraffic")],
  ["get", "/v1/looker/rankings", route, lazy(load_developer_api, "apiLookerRankings")],
  ["get", "/v1/looker/local", route, lazy(load_developer_api, "apiLookerLocal")],
  ["get", "/v1/looker/business-profile", route, lazy(load_developer_api, "apiLookerBusinessProfile")],
  ["get", "/v1/looker/review-themes", route, lazy(load_developer_api, "apiLookerReviewThemes")],
  ["get", "/v1/webhooks/:id/deliveries", paramRoute, lazy(load_webhook_deliveries, "apiListWebhookDeliveries")],
  ["get", "/v1/audits/:id", route, lazy(load_developer_api, "apiGetAudit")],
  ["get", "/v1/audits/:id/issues", route, lazy(load_developer_api, "apiGetAuditIssues")],
  ["get", "/v1/audits/:id/report", route, lazy(load_developer_api, "apiGetAuditReport")],
  ["get", "/v1/audits/:id/compare", route, lazy(load_developer_api, "apiCompareAudits")],
  ["get", "/v1/audits/:id/paid-ads", route, lazy(load_developer_api, "apiGetPaidAds")],
  ["get", "/v1/audits/:id/repair-queue", route, lazy(load_developer_api, "apiGetRepairQueue")],
  ["get", "/v1/audits/:id/link-opportunities", route, lazy(load_link_opportunities, "apiGetLinkOpportunities")],
  ["get", "/v1/audits/:id/data-assets", route, lazy(load_data_assets, "apiGetDataAssets")],
  ["get", "/v1/outreach/do-not-contact", route, lazy(load_do_not_contact, "apiGetDoNotContact")],
  ["get", "/v1/outreach/do-not-contact/check", route, lazy(load_do_not_contact, "apiCheckDoNotContact")],
  ["get", "/v1/audits/:id/post-stacks", route, lazy(load_post_stack, "apiPostStacks")],
  ["get", "/v1/audits/:id/serp-insights", route, lazy(load_serp_insights, "apiGetSerpInsights")],
  ["get", "/v1/audits/:id/rank-devices", route, lazy(load_rank_devices, "apiRankDevices")],
  ["get", "/v1/audits/:id/rank-keywords", route, lazy(load_rank_keywords, "apiRankKeywords")],
  ["get", "/v1/audits/:id/content-inventory", route, lazy(load_content_inventory, "apiContentInventory")],
  ["get", "/v1/audits/:id/keyword-trends", route, lazy(load_keyword_trends, "apiGetKeywordTrends")],
  ["get", "/v1/audits/:id/tag-rules", route, lazy(load_serp_insights, "apiGetTagRules")],
  ["get", "/v1/audits/:id/rank-depth", route, lazy(load_rank_depth, "apiGetRankDepth")],
  ["get", "/v1/audits/:id/competitor-playbook", route, lazy(load_competitor_playbook, "apiGetCompetitorPlaybook")],
  [
    "get",
    "/v1/audits/:id/repair-actions/:actionId/implementation.md",
    route,
    lazy(load_developer_api, "apiGetRepairActionImplementationPack")
  ],
  [
    "get",
    "/v1/audits/:id/repair-actions/:actionId/proof.md",
    route,
    lazy(load_developer_api, "apiGetRepairActionProofReceipt")
  ],
  ["get", "/v1/large-crawls", route, lazy(load_large_crawls, "apiListLargeRenderedCrawls")],
  ["get", "/v1/large-crawls/:id", route, lazy(load_large_crawls, "apiGetLargeRenderedCrawl")],
  ["get", "/v1/large-crawls/:id/issues/:file", route, lazy(load_large_crawls, "apiLargeCrawlIssueCsv")],
  ["get", "/v1/audits/:id/cms-fixes", paramRoute, lazy(load_cms_fixes, "getCmsFixes")],
  ["get", "/v1/audits/:id/power-links", paramRoute, lazy(load_power_links, "getPowerLinks")],
  ["get", "/v1/redirects/trace", route, lazy(load_redirects, "apiTraceRedirect")],
  ["get", "/v1/audits/:id/redirects", paramRoute, lazy(load_redirects, "apiListRedirects")],
  ["get", "/v1/audits/:id/reviews", route, lazy(load_review_replies, "getReportReviews")],
  ["get", "/v1/audits/:id/review-themes", route, lazy(load_review_replies, "getReportReviewThemes")],
  ["get", "/v1/audits/:id/review-watch", route, lazy(load_review_replies, "getReportReviewWatch")],
  ["get", "/v1/audits/:id/gbp-posts", route, lazy(load_gbp_posts, "getReportGbpPosts")],
  ["get", "/v1/audits/:id/review-requests", route, lazy(load_review_requests, "getReportReviewRequests")],
  ["get", "/v1/audits/:id/local-baseline", route, lazy(load_local_baseline, "getLocalBaseline")],
  ["get", "/v1/audits/:id/amazon-search", route, lazy(load_amazon_search, "getAmazonSearch")],
  ["get", "/v1/audits/:id/review-sources", route, lazy(load_review_sources, "getReportReviewSources")],
  ["get", "/v1/audits/:id/gbp-edits", route, lazy(load_gbp_edits, "getReportGbpEdits")],
  ["get", "/v1/audits/:id/gbp-performance", route, lazy(load_local_report, "getGbpPerformance")],
  ["get", "/v1/audits/:id/local-grid", route, lazy(load_local_report, "getLocalGrid")],
  ["get", "/v1/agency/clients", badgeRoute, lazy(load_agency_api, "apiListClients")],
  ["get", "/v1/agency/clients/:host/log", badgeRoute, lazy(load_agency_api, "apiGetClientLog")],
  ["get", "/v1/agency/clients/:host/portal-users", badgeRoute, lazy(load_agency_api, "apiListPortalUsers")],
  ["get", "/v1/agency/prospects", badgeRoute, lazy(load_agency_api, "apiListProspects")],
  ["get", "/v1/social-leads", route, lazy(load_social_leads, "socialLeads")],
  ["get", "/v1/agency/proposals", badgeRoute, lazy(load_agency_api, "apiListProposals")],
  ["get", "/v1/audits/:id/shares", badgeRoute, lazy(load_agency_api, "apiListShares")],
  ["get", "/v1/audits/:id/client-summary", badgeRoute, lazy(load_agency_api, "apiGetClientSummary")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
