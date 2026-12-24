import { badgeRoute, lazy, paramRoute, route } from "../lib/route-kit.js";

const load_ad_copy = () => import("../routes/ad-copy.js");
const load_agency_onboarding = () => import("../routes/agency-onboarding.js");
const load_amazon_search = () => import("../routes/amazon-search.js");
const load_callrail = () => import("../routes/callrail.js");
const load_competitor_playbook = () => import("../routes/competitor-playbook.js");
const load_gbp_edits = () => import("../routes/gbp-edits.js");
const load_gbp_posts = () => import("../routes/gbp-posts.js");
const load_keyword_trends = () => import("../routes/keyword-trends.js");
const load_link_opportunities = () => import("../routes/link-opportunities.js");
const load_local_baseline = () => import("../routes/local-baseline.js");
const load_power_links = () => import("../routes/power-links.js");
const load_rank_depth = () => import("../routes/rank-depth.js");
const load_rank_devices = () => import("../routes/rank-devices.js");
const load_rank_import = () => import("../routes/rank-import.js");
const load_rank_keywords = () => import("../routes/rank-keywords.js");
const load_research = () => import("../routes/research.js");
const load_review_replies = () => import("../routes/review-replies.js");
const load_review_requests = () => import("../routes/review-requests.js");
const load_review_sources = () => import("../routes/review-sources.js");
const load_serp_insights = () => import("../routes/serp-insights.js");

const ROUTES = [
  ["get", "/api/reports/:id/competitor-playbook", route, lazy(load_competitor_playbook, "getCompetitorPlaybook")],
  ["post", "/api/reports/:id/competitor-playbook", route, lazy(load_competitor_playbook, "uploadCompetitorPlaybook")],
  ["get", "/api/reports/:id/link-opportunities", route, lazy(load_link_opportunities, "getReportLinkOpportunities")],
  ["get", "/api/reports/:id/reviews", route, lazy(load_review_replies, "getReportReviews")],
  ["get", "/api/reports/:id/review-requests", route, lazy(load_review_requests, "getReportReviewRequests")],
  ["get", "/api/reports/:id/local-baseline", route, lazy(load_local_baseline, "getLocalBaseline")],
  ["post", "/api/reports/:id/local-baseline", route, lazy(load_local_baseline, "saveLocalBaseline")],
  ["get", "/api/reports/:id/amazon-search", route, lazy(load_amazon_search, "getAmazonSearch")],
  ["put", "/api/reports/:id/amazon-search", route, lazy(load_amazon_search, "saveAmazonSearch")],
  ["post", "/api/reports/:id/amazon-search/check", route, lazy(load_amazon_search, "checkAmazonSearch")],
  ["post", "/api/reports/:id/review-requests", route, lazy(load_review_requests, "sendReportReviewRequests")],
  ["post", "/api/reports/:id/review-requests/cancel", route, lazy(load_review_requests, "cancelReportReviewRequests")],
  ["post", "/api/reports/:id/review-drafts", route, lazy(load_review_replies, "draftReportReviewReplies")],
  ["get", "/api/reports/:id/review-themes", route, lazy(load_review_replies, "getReportReviewThemes")],
  ["post", "/api/reports/:id/review-themes", route, lazy(load_review_replies, "runReportReviewThemes")],
  ["put", "/api/reports/:id/reviews/:reviewId/reply", route, lazy(load_review_replies, "postReportReviewReply")],
  ["get", "/api/reports/:id/review-watch", route, lazy(load_review_replies, "getReportReviewWatch")],
  ["get", "/api/reports/:id/review-sources", route, lazy(load_review_sources, "getReportReviewSources")],
  ["put", "/api/reports/:id/review-sources", route, lazy(load_review_sources, "putReportReviewSource")],
  ["post", "/api/reports/:id/review-sources/reply", route, lazy(load_review_sources, "replyReportSourceReview")],
  ["delete", "/api/reports/:id/review-sources/:source", route, lazy(load_review_sources, "deleteReportReviewSource")],
  ["put", "/api/reports/:id/review-watch", route, lazy(load_review_replies, "putReportReviewWatch")],
  [
    "delete",
    "/api/reports/:id/review-watch/replies/:reviewId",
    route,
    lazy(load_review_replies, "undoReportAutoReply")
  ],
  ["get", "/api/reports/:id/gbp-posts", route, lazy(load_gbp_posts, "getReportGbpPosts")],
  ["post", "/api/reports/:id/gbp-posts", route, lazy(load_gbp_posts, "createReportGbpPost")],
  ["delete", "/api/reports/:id/gbp-posts/:postId", route, lazy(load_gbp_posts, "cancelReportGbpPost")],
  ["get", "/api/reports/:id/gbp-edits", route, lazy(load_gbp_edits, "getReportGbpEdits")],
  ["get", "/api/reports/:id/gbp-edits/categories", route, lazy(load_gbp_edits, "searchReportGbpCategories")],
  ["get", "/api/reports/:id/gbp-edits/attributes", route, lazy(load_gbp_edits, "getReportGbpAttributes")],
  ["get", "/api/reports/:id/gbp-edits/links", route, lazy(load_gbp_edits, "getReportGbpLinks")],
  ["post", "/api/reports/:id/gbp-edits/preview", route, lazy(load_gbp_edits, "previewReportGbpEdit")],
  ["post", "/api/reports/:id/gbp-edits/apply", route, lazy(load_gbp_edits, "applyReportGbpEdit")],
  ["post", "/api/reports/:id/gbp-edits/google-updates", route, lazy(load_gbp_edits, "resolveReportGoogleUpdate")],
  ["post", "/api/reports/:id/gbp-edits/:editId/undo", route, lazy(load_gbp_edits, "undoReportGbpEdit")],
  ["get", "/api/reports/:id/serp-insights", route, lazy(load_serp_insights, "getReportSerpInsights")],
  ["get", "/api/reports/:id/rank-devices", route, lazy(load_rank_devices, "reportRankDevices")],
  ["put", "/api/reports/:id/rank-devices", route, lazy(load_rank_devices, "reportRankDevices")],
  ["get", "/api/reports/:id/rank-keywords", route, lazy(load_rank_keywords, "reportRankKeywords")],
  ["put", "/api/reports/:id/rank-keywords", route, lazy(load_rank_keywords, "reportRankKeywords")],
  ["get", "/api/reports/:id/keyword-trends", route, lazy(load_keyword_trends, "getReportKeywordTrends")],
  ["put", "/api/reports/:id/serp-insights", route, lazy(load_serp_insights, "saveReportSerpSettings")],
  ["get", "/api/reports/:id/rank-depth", route, lazy(load_rank_depth, "getReportRankDepth")],
  ["put", "/api/reports/:id/rank-depth", route, lazy(load_rank_depth, "saveReportRankDepth")],
  ["post", "/api/reports/:id/keyword-research", route, lazy(load_research, "postKeywordResearch")],
  ["post", "/api/reports/:id/keyword-gap", route, lazy(load_research, "postKeywordGap")],
  ["post", "/api/reports/:id/keyword-metrics", route, lazy(load_research, "postKeywordMetrics")],
  ["post", "/api/reports/:id/serp-results", route, lazy(load_research, "postSerpResults")],
  ["post", "/api/reports/:id/competitor-ads", route, lazy(load_research, "postCompetitorAds")],
  ["post", "/api/reports/:id/backlink-depth", route, lazy(load_research, "postBacklinkDepth")],
  ["post", "/api/reports/:id/rank-history", route, lazy(load_rank_import, "postReportRankImport")],
  ["get", "/api/reports/:id/link-outreach/:action", route, lazy(load_link_opportunities, "reportLinkOutreach")],
  ["post", "/api/reports/:id/link-outreach/:action", route, lazy(load_link_opportunities, "reportLinkOutreach")],
  ["post", "/api/reports/:id/ad-copy", route, lazy(load_ad_copy, "runReportAdCopy")],
  ["post", "/api/reports/:id/ads-changes", route, lazy(load_ad_copy, "runReportAdsChanges")],
  ["post", "/api/reports/:id/ad-drafts", route, lazy(load_ad_copy, "runReportAdDraft")],
  ["get", "/api/reports/:id/callrail", paramRoute, lazy(load_callrail, "reportCallRail")],
  ["get", "/api/reports/:id/power-links", paramRoute, lazy(load_power_links, "getPowerLinks")],
  ["get", "/api/reports/:id/peer-benchmark", badgeRoute, lazy(load_agency_onboarding, "getPeerBenchmark")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
