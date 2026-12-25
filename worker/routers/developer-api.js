import { badgeRoute, lazy, paramRoute, route } from "../lib/route-kit.js";
import * as access from "../routes/access.js";

const load_agency_api = () => import("../routes/agency-api.js");
const load_ai_search_performance = () => import("../routes/ai-search-performance.js");
const load_ai_visibility = () => import("../routes/ai-visibility.js");
const load_amazon_search = () => import("../routes/amazon-search.js");
const load_bing_api = () => import("../routes/bing-api.js");
const load_cms_fixes = () => import("../routes/cms-fixes.js");
const load_competitor_playbook = () => import("../routes/competitor-playbook.js");
const load_content_score = () => import("../routes/content-score.js");
const load_developer_api = () => import("../routes/developer-api.js");
const load_do_not_contact = () => import("../routes/do-not-contact.js");
const load_email_preferences = () => import("../routes/email-preferences.js");
const load_gbp_edits = () => import("../routes/gbp-edits.js");
const load_gbp_posts = () => import("../routes/gbp-posts.js");
const load_large_crawls = () => import("../routes/large-crawls.js");
const load_link_opportunities = () => import("../routes/link-opportunities.js");
const load_local_baseline = () => import("../routes/local-baseline.js");
const load_post_stack = () => import("../routes/post-stack.js");
const load_rank_depth = () => import("../routes/rank-depth.js");
const load_rank_devices = () => import("../routes/rank-devices.js");
const load_rank_import = () => import("../routes/rank-import.js");
const load_rank_keywords = () => import("../routes/rank-keywords.js");
const load_redirects = () => import("../routes/redirects.js");
const load_research = () => import("../routes/research.js");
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
  ["get", "/api/developer", route, lazy(load_developer_api, "getDeveloperApiSummary")],
  ["post", "/api/developer/tokens", route, lazy(load_developer_api, "createDeveloperApiToken")],
  ["patch", "/api/developer/tokens/:id", route, lazy(load_developer_api, "updateDeveloperApiToken")],
  ["delete", "/api/developer/tokens/:id", route, lazy(load_developer_api, "revokeDeveloperApiToken")],
  ["post", "/api/developer/webhooks", route, lazy(load_developer_api, "createDeveloperWebhook")],
  ["patch", "/api/developer/webhooks/:id", route, lazy(load_developer_api, "updateDeveloperWebhook")],
  ["delete", "/api/developer/webhooks/:id", route, lazy(load_developer_api, "revokeDeveloperWebhook")],
  ["post", "/api/developer/webhooks/:id/rotate", paramRoute, lazy(load_developer_api, "rotateDeveloperWebhookSecret")],
  [
    "get",
    "/api/developer/webhooks/:id/deliveries",
    paramRoute,
    lazy(load_webhook_deliveries, "appListWebhookDeliveries")
  ],
  [
    "post",
    "/api/developer/webhooks/:id/deliveries/:deliveryId/redeliver",
    paramRoute,
    lazy(load_webhook_deliveries, "appRedeliverWebhookEvent")
  ],
  ["post", "/api/developer/webhooks/:id/test", paramRoute, lazy(load_webhook_deliveries, "appSendWebhookTestEvent")],
  ["post", "/v1/ai-visibility/sites", route, lazy(load_ai_visibility, "createAiVisibilitySite")],
  ["patch", "/v1/ai-visibility/sites/:id", route, lazy(load_ai_visibility, "updateAiVisibilitySite")],
  ["post", "/v1/ai-visibility/sites/:id/run", route, lazy(load_ai_visibility, "runAiVisibilitySiteNow")],
  ["post", "/v1/ai-visibility/explore", route, lazy(load_ai_visibility, "exploreAiVisibility")],
  ["delete", "/v1/ai-visibility/sites/:id", route, lazy(load_ai_visibility, "deleteAiVisibilitySite")],
  ["post", "/v1/ai-visibility/sites/:id/follow-ups/track", route, lazy(load_ai_visibility, "trackAiFollowUp")],
  ["post", "/v1/ai-visibility/sites/:id/prompt-volumes", route, lazy(load_ai_visibility, "getAiPromptVolumes")],
  ["post", "/v1/ai-visibility/mentions", route, lazy(load_ai_visibility, "lookupAiMentions")],
  ["post", "/v1/search-console/query", route, lazy(load_search_console_api, "apiGscQuery")],
  ["post", "/v1/search-console/inspect", route, lazy(load_search_console_api, "apiGscInspect")],
  ["post", "/v1/search-console/sitemaps", route, lazy(load_search_console_api, "apiGscSubmitSitemap")],
  ["post", "/v1/bing/url-info", route, lazy(load_bing_api, "apiBingUrlInfo")],
  ["post", "/v1/bing/submit-urls", route, lazy(load_bing_api, "apiBingSubmitUrls")],
  ["post", "/v1/bing/sitemaps", route, lazy(load_bing_api, "apiBingSubmitSitemap")],
  ["post", "/v1/bing/ai-citations", route, lazy(load_bing_api, "apiBingAiCitations")],
  ["post", "/v1/page-check", route, lazy(load_developer_api, "apiPageCheck")],
  ["post", "/v1/content-briefs", route, lazy(load_content_score, "apiCreateContentBrief")],
  ["patch", "/v1/content-briefs/:id", route, lazy(load_content_score, "apiCustomiseContentBrief")],
  ["post", "/v1/content-briefs/:id/score", route, lazy(load_content_score, "apiScoreContentDraft")],
  ["post", "/v1/content-briefs/:id/draft", route, lazy(load_content_score, "apiSaveContentDraft")],
  ["post", "/v1/draft-check", route, lazy(load_content_score, "apiDraftCheck")],
  ["patch", "/v1/link-alerts", route, lazy(load_email_preferences, "apiUpdateLinkAlerts")],
  [
    "post",
    "/v1/sites/:host/ai-search-performance",
    route,
    lazy(load_ai_search_performance, "apiPostAiSearchPerformance")
  ],
  [
    "delete",
    "/v1/sites/:host/ai-search-performance",
    route,
    lazy(load_ai_search_performance, "apiDeleteAiSearchPerformance")
  ],
  ["post", "/v1/sites/:host/notes", route, lazy(load_site_notes, "apiPostSiteNote")],
  ["delete", "/v1/sites/:host/notes/:id", route, lazy(load_site_notes, "apiRemoveSiteNote")],
  ["put", "/v1/sites/:host/segments", route, lazy(load_site_segments, "apiPutSiteSegments")],
  ["put", "/v1/sites/:host/profile", route, lazy(load_site_profile, "apiPutSiteProfile")],
  ["patch", "/v1/sites/:host/settings", route, lazy(load_site_settings, "apiUpdateSiteSettings")],
  ["post", "/v1/projects", route, lazy(load_developer_api, "apiCreateProject")],
  ["post", "/v1/projects/bulk", route, lazy(load_developer_api, "apiCreateProjectsBulk")],
  ["post", "/v1/projects/:id/verify", route, access.apiVerifySite],
  ["delete", "/v1/projects/:id", route, access.apiRemoveSite],
  ["post", "/v1/webhooks", route, lazy(load_developer_api, "apiCreateWebhook")],
  ["patch", "/v1/webhooks/:id", route, lazy(load_developer_api, "apiUpdateWebhook")],
  ["delete", "/v1/webhooks/:id", route, lazy(load_developer_api, "apiRevokeWebhook")],
  [
    "post",
    "/v1/webhooks/:id/deliveries/:deliveryId/redeliver",
    paramRoute,
    lazy(load_webhook_deliveries, "apiRedeliverWebhookEvent")
  ],
  ["post", "/v1/webhooks/:id/test", paramRoute, lazy(load_webhook_deliveries, "apiSendWebhookTestEvent")],
  ["post", "/v1/audits", route, lazy(load_developer_api, "apiCreateAudit")],
  ["delete", "/v1/audits/:id", route, lazy(load_developer_api, "apiDeleteAudit")],
  ["post", "/v1/audits/:id/ad-copy", route, lazy(load_developer_api, "apiWriteAdCopy")],
  ["post", "/v1/audits/:id/ask", route, lazy(load_developer_api, "apiAskAudit")],
  ["post", "/v1/audits/:id/ads-changes", route, lazy(load_developer_api, "apiApplyAdsChanges")],
  ["post", "/v1/audits/:id/ad-drafts", route, lazy(load_developer_api, "apiPublishAdDraft")],
  ["put", "/v1/audits/:id/outreach", route, lazy(load_link_opportunities, "apiSaveOutreach")],
  ["post", "/v1/outreach/do-not-contact", route, lazy(load_do_not_contact, "apiAddToDoNotContact")],
  ["delete", "/v1/outreach/do-not-contact/:entry", route, lazy(load_do_not_contact, "apiRemoveFromDoNotContact")],
  ["post", "/v1/audits/:id/post-stacks", route, lazy(load_post_stack, "apiPostStacks")],
  ["post", "/v1/audits/:id/post-stacks/check", route, lazy(load_post_stack, "apiPostStacks")],
  ["put", "/v1/audits/:id/post-stacks/:stack_id", route, lazy(load_post_stack, "apiPostStacks")],
  ["post", "/v1/audits/:id/post-stacks/:stack_id/index", route, lazy(load_post_stack, "apiPostStacks")],
  ["post", "/v1/audits/:id/post-stacks/:stack_id/publish", route, lazy(load_post_stack, "apiPostStacks")],
  ["put", "/v1/audits/:id/rank-devices", route, lazy(load_rank_devices, "apiRankDevices")],
  ["put", "/v1/audits/:id/rank-keywords", route, lazy(load_rank_keywords, "apiRankKeywords")],
  ["put", "/v1/audits/:id/serp-insights", route, lazy(load_serp_insights, "apiSaveSerpSettings")],
  ["put", "/v1/audits/:id/rank-depth", route, lazy(load_rank_depth, "apiSaveRankDepth")],
  ["post", "/v1/audits/:id/keyword-research", route, lazy(load_research, "apiKeywordResearch")],
  ["post", "/v1/audits/:id/backlink-depth", route, lazy(load_research, "apiBacklinkDepth")],
  ["post", "/v1/audits/:id/keyword-gap", route, lazy(load_research, "apiKeywordGap")],
  ["post", "/v1/audits/:id/competitors", route, lazy(load_research, "apiFindCompetitors")],
  ["post", "/v1/audits/:id/keyword-metrics", route, lazy(load_research, "apiKeywordMetrics")],
  ["post", "/v1/audits/:id/serp-results", route, lazy(load_research, "apiSerpResults")],
  ["post", "/v1/audits/:id/competitor-ads", route, lazy(load_research, "apiCompetitorAds")],
  ["post", "/v1/audits/:id/competitor-playbook", route, lazy(load_competitor_playbook, "apiUploadCompetitorPlaybook")],
  ["post", "/v1/audits/:id/rank-history", route, lazy(load_rank_import, "apiRankImport")],
  ["patch", "/v1/audits/:id/repair-queue", route, lazy(load_developer_api, "apiSaveRepairQueue")],
  ["post", "/v1/audits/:id/repair-actions", route, lazy(load_developer_api, "apiCreateRepairAction")],
  ["patch", "/v1/audits/:id/repair-actions/:actionId", route, lazy(load_developer_api, "apiUpdateRepairAction")],
  ["post", "/v1/large-crawls", route, lazy(load_large_crawls, "apiCreateLargeRenderedCrawl")],
  ["post", "/v1/large-crawls/:id/retry", route, lazy(load_large_crawls, "apiRetryLargeRenderedCrawl")],
  ["post", "/v1/large-crawls/:id/batches/claim", route, lazy(load_large_crawls, "apiClaimLargeRenderedCrawlBatch")],
  ["post", "/v1/large-crawls/:id/batches/process", route, lazy(load_large_crawls, "apiProcessLargeRenderedCrawlBatch")],
  [
    "post",
    "/v1/large-crawls/:id/batches/:batchId/proof",
    route,
    lazy(load_large_crawls, "apiSaveLargeRenderedCrawlBatchProof")
  ],
  ["post", "/v1/large-crawls/:id/merge", route, lazy(load_large_crawls, "apiMarkLargeRenderedCrawlReadyToMerge")],
  ["post", "/v1/audits/:id/cms-fixes/preview", paramRoute, lazy(load_cms_fixes, "previewCmsFixes")],
  ["post", "/v1/audits/:id/cms-fixes/apply", paramRoute, lazy(load_cms_fixes, "applyCmsFixes")],
  ["post", "/v1/audits/:id/redirects/preview", paramRoute, lazy(load_redirects, "apiPreviewRedirect")],
  ["post", "/v1/audits/:id/redirects", paramRoute, lazy(load_redirects, "apiSetRedirect")],
  ["post", "/v1/audits/:id/cms-fixes/:applicationId/rollback", paramRoute, lazy(load_cms_fixes, "rollbackCmsFix")],
  ["post", "/v1/audits/:id/cms-fixes/:applicationId/verify", paramRoute, lazy(load_cms_fixes, "verifyCmsFix")],
  ["post", "/v1/audits/:id/review-drafts", route, lazy(load_review_replies, "draftReportReviewReplies")],
  ["post", "/v1/audits/:id/review-themes", route, lazy(load_review_replies, "runReportReviewThemes")],
  ["put", "/v1/audits/:id/reviews/:reviewId/reply", route, lazy(load_review_replies, "postReportReviewReply")],
  ["put", "/v1/audits/:id/review-watch", route, lazy(load_review_replies, "putReportReviewWatch")],
  ["delete", "/v1/audits/:id/review-watch/replies/:reviewId", route, lazy(load_review_replies, "undoReportAutoReply")],
  ["post", "/v1/audits/:id/gbp-posts", route, lazy(load_gbp_posts, "createReportGbpPost")],
  ["delete", "/v1/audits/:id/gbp-posts/:postId", route, lazy(load_gbp_posts, "cancelReportGbpPost")],
  ["post", "/v1/audits/:id/local-baseline", route, lazy(load_local_baseline, "saveLocalBaseline")],
  ["put", "/v1/audits/:id/amazon-search", route, lazy(load_amazon_search, "saveAmazonSearch")],
  ["post", "/v1/audits/:id/amazon-search/check", route, lazy(load_amazon_search, "checkAmazonSearch")],
  ["post", "/v1/audits/:id/review-requests", route, lazy(load_review_requests, "sendReportReviewRequests")],
  ["post", "/v1/audits/:id/review-requests/cancel", route, lazy(load_review_requests, "cancelReportReviewRequests")],
  ["put", "/v1/audits/:id/review-sources", route, lazy(load_review_sources, "putReportReviewSource")],
  ["post", "/v1/audits/:id/review-sources/reply", route, lazy(load_review_sources, "replyReportSourceReview")],
  ["delete", "/v1/audits/:id/review-sources/:source", route, lazy(load_review_sources, "deleteReportReviewSource")],
  ["post", "/v1/audits/:id/gbp-edits/preview", route, lazy(load_gbp_edits, "previewReportGbpEdit")],
  ["post", "/v1/audits/:id/gbp-edits/apply", route, lazy(load_gbp_edits, "applyReportGbpEdit")],
  ["post", "/v1/audits/:id/gbp-edits/:editId/undo", route, lazy(load_gbp_edits, "undoReportGbpEdit")],
  ["patch", "/v1/agency/clients/:host", badgeRoute, lazy(load_agency_api, "apiUpdateClient")],
  ["post", "/v1/agency/clients/:host/log", badgeRoute, lazy(load_agency_api, "apiAddClientLog")],
  ["put", "/v1/agency/clients/:host/report", badgeRoute, lazy(load_agency_api, "apiSetClientReport")],
  ["post", "/v1/agency/clients/:host/portal-users", badgeRoute, lazy(load_agency_api, "apiAddPortalUser")],
  ["delete", "/v1/agency/clients/:host/portal-users", badgeRoute, lazy(load_agency_api, "apiRemovePortalUser")],
  ["post", "/v1/agency/intake-links", badgeRoute, lazy(load_agency_api, "apiCreateIntakeLink")],
  ["delete", "/v1/agency/intake-links/:id", badgeRoute, lazy(load_agency_api, "apiRevokeIntakeLink")],
  ["delete", "/v1/agency/proposals/:id", badgeRoute, lazy(load_agency_api, "apiRevokeProposal")],
  ["delete", "/v1/audits/:id/shares/:share_id", badgeRoute, lazy(load_agency_api, "apiRevokeShare")],
  ["post", "/v1/agency/prospects", badgeRoute, lazy(load_agency_api, "apiStartProspects")],
  ["post", "/v1/agency/leads", badgeRoute, lazy(load_agency_api, "apiFindLeads")],
  ["post", "/v1/social-leads", route, lazy(load_social_leads, "socialLeads")],
  ["put", "/v1/social-leads/settings", route, lazy(load_social_leads, "socialLeads")],
  ["post", "/v1/social-leads/scan", route, lazy(load_social_leads, "socialLeads")],
  ["patch", "/v1/social-leads/:id", route, lazy(load_social_leads, "socialLeads")],
  ["post", "/v1/audits/:id/proposals", badgeRoute, lazy(load_agency_api, "apiCreateProposal")],
  ["post", "/v1/audits/:id/share", badgeRoute, lazy(load_agency_api, "apiCreateShare")],
  ["post", "/v1/audits/:id/client-summary", badgeRoute, lazy(load_agency_api, "apiDraftClientSummary")],
  ["put", "/v1/audits/:id/client-summary", badgeRoute, lazy(load_agency_api, "apiEditClientSummary")],
  ["post", "/v1/audits/:id/send-to-clients", badgeRoute, lazy(load_agency_api, "apiSendToClients")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
