import { lazy, paramRoute, route } from "../lib/route-kit.js";

const load_analytics_sources = () => import("../routes/analytics-sources.js");
const load_bigquery = () => import("../routes/bigquery.js");
const load_bing_webmaster = () => import("../routes/bing-webmaster.js");
const load_callrail = () => import("../routes/callrail.js");
const load_channels = () => import("../routes/channels.js");
const load_github = () => import("../routes/github.js");
const load_gohighlevel = () => import("../routes/gohighlevel.js");
const load_google = () => import("../routes/google.js");
const load_microsoft_ads = () => import("../routes/microsoft-ads.js");
const load_openai_ads = () => import("../routes/openai-ads.js");
const load_push = () => import("../routes/push.js");
const load_review_sources = () => import("../routes/review-sources.js");

const ROUTES = [
  ["get", "/api/google", route, lazy(load_google, "getGoogleStatus")],
  ["post", "/api/google/connect", route, lazy(load_google, "startGoogleConnect")],
  ["get", "/api/google/callback", route, lazy(load_google, "finishGoogleConnect")],
  ["get", "/api/google/properties", route, lazy(load_google, "getGoogleProperties")],
  ["get", "/api/google/platforms", route, lazy(load_google, "getGooglePlatforms")],
  ["put", "/api/google/sites", route, lazy(load_google, "saveGoogleSiteLink")],
  ["delete", "/api/google", route, lazy(load_google, "deleteGoogleConnection")],
  ["get", "/api/bing-webmaster", route, lazy(load_bing_webmaster, "getBingWebmasterStatus")],
  ["put", "/api/bing-webmaster", route, lazy(load_bing_webmaster, "saveBingWebmasterKey")],
  ["delete", "/api/bing-webmaster", route, lazy(load_bing_webmaster, "deleteBingWebmasterConnection")],
  ["get", "/api/microsoft-ads", route, lazy(load_microsoft_ads, "getMicrosoftAdsStatus")],
  ["post", "/api/microsoft-ads/connect", route, lazy(load_microsoft_ads, "startMicrosoftAdsConnect")],
  ["get", "/api/microsoft-ads/callback", route, lazy(load_microsoft_ads, "finishMicrosoftAdsConnect")],
  ["delete", "/api/microsoft-ads", route, lazy(load_microsoft_ads, "deleteMicrosoftAdsConnection")],
  ["get", "/api/openai-ads", route, lazy(load_openai_ads, "getOpenaiAdsStatus")],
  ["put", "/api/openai-ads", route, lazy(load_openai_ads, "saveOpenaiAdsKey")],
  ["delete", "/api/openai-ads", route, lazy(load_openai_ads, "deleteOpenaiAdsKey")],
  ["post", "/api/review-sources/facebook/connect", route, lazy(load_review_sources, "startFacebookConnect")],
  ["get", "/api/review-sources/facebook/callback", route, lazy(load_review_sources, "finishFacebookConnect")],
  ["delete", "/api/review-sources/facebook", route, lazy(load_review_sources, "removeFacebook")],
  ["post", "/api/review-sources/trustpilot/connect", route, lazy(load_review_sources, "startTrustpilotConnect")],
  ["get", "/api/review-sources/trustpilot/callback", route, lazy(load_review_sources, "finishTrustpilotConnect")],
  ["delete", "/api/review-sources/trustpilot", route, lazy(load_review_sources, "removeTrustpilot")],
  ["get", "/api/push", route, lazy(load_push, "getPushSettings")],
  ["post", "/api/push/subscriptions", route, lazy(load_push, "savePushSubscription")],
  ["post", "/api/push/subscriptions/delete", route, lazy(load_push, "deletePushSubscription")],
  ["post", "/api/push/test", route, lazy(load_push, "testPush")],
  ["get", "/api/github", route, lazy(load_github, "getGitHubConnection")],
  ["post", "/api/github/connect", route, lazy(load_github, "startGitHubConnect")],
  ["get", "/api/github/callback", route, lazy(load_github, "finishGitHubConnect")],
  ["delete", "/api/github", route, lazy(load_github, "disconnectGitHub")],
  ["get", "/api/analytics-sources", route, lazy(load_analytics_sources, "listSources")],
  ["put", "/api/analytics-sources", route, lazy(load_analytics_sources, "saveSource")],
  ["delete", "/api/analytics-sources/:host", paramRoute, lazy(load_analytics_sources, "deleteSource")],
  ["get", "/api/gohighlevel", route, lazy(load_gohighlevel, "getHighLevel")],
  ["post", "/api/gohighlevel/connect", route, lazy(load_gohighlevel, "startHighLevelConnect")],
  ["get", "/api/gohighlevel/callback", route, lazy(load_gohighlevel, "finishHighLevelConnect")],
  [
    "get",
    "/api/gohighlevel/locations/:locationId/pipelines",
    paramRoute,
    lazy(load_gohighlevel, "listHighLevelPipelines")
  ],
  ["put", "/api/gohighlevel/locations/:locationId", paramRoute, lazy(load_gohighlevel, "saveHighLevelLocation")],
  [
    "post",
    "/api/gohighlevel/locations/:locationId/summary",
    paramRoute,
    lazy(load_gohighlevel, "pushHighLevelSummary")
  ],
  ["delete", "/api/gohighlevel/locations/:locationId", paramRoute, lazy(load_gohighlevel, "deleteHighLevelLocation")],
  ["get", "/api/callrail", route, lazy(load_callrail, "getCallRail")],
  ["post", "/api/callrail/check", route, lazy(load_callrail, "checkCallRail")],
  ["post", "/api/callrail", route, lazy(load_callrail, "saveCallRail")],
  ["post", "/api/callrail/sync", route, lazy(load_callrail, "syncCallRailNow")],
  ["delete", "/api/callrail", route, lazy(load_callrail, "deleteCallRail")],
  ["get", "/api/bigquery", route, lazy(load_bigquery, "getBigQueryExport")],
  ["post", "/api/bigquery", route, lazy(load_bigquery, "saveBigQueryExport")],
  ["delete", "/api/bigquery", route, lazy(load_bigquery, "deleteBigQueryExport")],
  ["post", "/api/bigquery/export", route, lazy(load_bigquery, "exportBigQueryNow")],
  ["get", "/api/channels", route, lazy(load_channels, "getChannels")],
  ["post", "/api/channels/:provider/connect", paramRoute, lazy(load_channels, "startChannelConnect")],
  ["delete", "/api/channels/:provider", paramRoute, lazy(load_channels, "disconnectChannel")],
  ["get", "/api/connect/:provider/callback", paramRoute, lazy(load_channels, "finishChannelConnect")],
  ["get", "/api/channels/etsy/audit", paramRoute, lazy(load_channels, "getEtsyAudit")],
  ["get", "/api/channels/amazon/audit", paramRoute, lazy(load_channels, "getAmazonAudit")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
