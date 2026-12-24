import { Hono } from "hono";
import { aiPausedResponse, installAiFetchGuard, isAiBudgetError } from "./lib/ai-spend-guard.js";
import { coverageResponse } from "./lib/answer-coverage.js";
import { useShopifyEgress } from "./lib/shopify-egress.js";
import { EMAIL_EVENTS_QUEUE, handleEmailEvents } from "./lib/email-guard.js";
import { isOwnPrivatePath } from "../shared/user-pages.js";
import { isEmailConfigured } from "../shared/fulfillment.js";
import { VERSION } from "../shared/audit-basics.js";
import { noindexPaths, rootSitemap } from "../shared/root-sitemap.js";
import { MOVED_PATHS } from "../shared/growth-paths.js";
import { referralsOn } from "./lib/referrals.js";
import { indexNowKeyFileBody, indexNowKeyFilePaths } from "../shared/index-now.js";
import * as support from "./routes/support.js";
import {
  json,
  jsonNoStore,
  secureHeaders,
  withPrivateHeaders,
  withScriptNonce,
  withSecurityHeaders
} from "./lib/http.js";
import { liveCmsNames, withLiveCmsClaims } from "./lib/integration-ready.js";
import { reportDomainsOn, withLiveReportDomainClaims } from "./lib/report-domain-claims.js";
import { shellWithSummary, STREAMED_PAGES, wantsInlineSummary, withPendingConnect } from "./lib/beta-shell.js";
import { isSafeUuid } from "./lib/text.js";
import { apiRateLimits, rateLimitHeaders, refundApiKeyUnit, unitRefundedFor } from "./lib/api-key-caps.js";
import { betaAccessStatus, createAdminSession, revokeAdminSession } from "./lib/auth.js";
import { hasFullReportAccess, planRequiredResponse, teaserReportsOn } from "./lib/plan-access.js";
import { dodoCountryFromRequest } from "../shared/dodo.js";
import { listedPlanPrice, loadPublicPlans } from "./lib/plan-pricing.js";
import { ownRobotsTxt } from "../shared/ai-access-policy.js";
import { hasLookSwitch, lookCookieHeader, previewLook, withServerLook } from "./lib/new-look.js";
import { OFFER_KEYS } from "../shared/offers.js";
import { approvedQuotes } from "./lib/customer-quotes.js";
import { LOCALES, LOCALIZED_PATHS, localizedPath, parseLocalizedPath } from "../shared/localized-pages.js";
import {
  isLocalizedPageReady,
  localizedPageResponse,
  localizedSitemap,
  refreshLocalizedPages,
  withPageHreflang
} from "./routes/localized-pages.js";
import { withD1Retry } from "./lib/d1-retry.js";
import {
  dbTimeOf,
  ownSiteSpeed,
  recordLatency,
  routeKey,
  serverTimingHeader,
  shouldSample,
  trackDbTime
} from "./lib/performance.js";
import { AUDITED_ROUTES, auditRouteResponse } from "./lib/audit-log.js";
import { sameSiteFormRefusal } from "./lib/same-site-forms.js";
import { routePath } from "hono/route";
import * as pages from "./routes/pages.js";
import { checkHtml, runPublicCheck } from "./routes/public-check.js";
import { registerSelfFetch } from "./lib/self-fetch.js";
import { toolPageHtml, toolsIndexHtml } from "./routes/tools.js";
import * as status from "./routes/status.js";
import { getCronHealth, recordOpsReport } from "./lib/reliability.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import * as access from "./routes/access.js";
import { pingIndexingApi } from "./lib/verticals.js";
import { checksIndexHtml, checksJson, checksMarkdown } from "./routes/checks.js";
import { issueHtml, issueMarkdownText, issuesIndexHtml } from "./routes/issues.js";
import {
  helpArticleHtml,
  helpArticleLookFinal,
  helpIndexHtml,
  helpInstallLinks,
  helpMarkdown,
  llmsFullText
} from "./routes/help.js";
import {
  accessibilityHtml,
  agenciesHtml,
  listedPriceLabel,
  pressHtml,
  securityHtml,
  securityQuestionnaireCsv
} from "./routes/company-pages.js";
import { aiPromptsHtml } from "./routes/ai-prompts-page.js";
import { agentSkillsHtml } from "./routes/agent-skills-page.js";
import { seoMythsHtml } from "./routes/seo-myths-page.js";
import * as growth from "./routes/growth-pages.js";
import { withDodoProducts } from "./lib/dodo-products.js";
import { SOCIAL_LEADS_ENABLED } from "../shared/feature-switches.js";
import {
  isPageRequest,
  jsonErrorResponse,
  maintenanceOn,
  malformedUrlResponse,
  maintenanceResponse,
  openDuringMaintenance,
  requestReference,
  serverErrorPage,
  wantsJsonNotFound
} from "./lib/error-pages.js";

const CANONICAL_HOST = "seofixkit.com";
const CANONICAL_ORIGIN = `https://${CANONICAL_HOST}`;

const API_PREFIXES = ["/api/", "/v1/", "/admin/"];

function executionContext(c) {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

installAiFetchGuard();

function route(handler) {
  return async (c) => {
    try {
      return await handler(c.req.raw, c.env, executionContext(c));
    } catch (error) {
      if (isAiBudgetError(error)) return aiPausedResponse();
      throw error;
    }
  };
}

function originOf(c) {
  const url = new URL(c.req.url);
  const hostname = url.hostname.toLowerCase();
  return hostname === CANONICAL_HOST || hostname === `www.${CANONICAL_HOST}` ? CANONICAL_ORIGIN : url.origin;
}

const LLMS_LINK = '</llms.txt>; rel="describedby"; type="text/plain"';

export const MARKETING_HTML_CACHE = "private, max-age=60, stale-while-revalidate=86400";

function textResponse(body, contentType, extraHeaders = {}) {
  const html = contentType.startsWith("text/html");
  const defaults = html ? { link: LLMS_LINK, "cache-control": MARKETING_HTML_CACHE } : {};
  return new Response(body, { headers: secureHeaders({ "content-type": contentType, ...defaults, ...extraHeaders }) });
}

function htmlPage(render) {
  return (c) => textResponse(render(originOf(c)), "text/html; charset=utf-8");
}

const IMMUTABLE_ASSET = /^\/assets\//;
const LONG_LIVED_ASSET = /^\/fonts\/|\.(?:png|webp|jpe?g|svg|ico|avif|woff2)$/;
const SHORT_LIVED_ASSET = /\.(?:css|js|txt|xml|json|webmanifest)$/;

function withAssetHeaders(response, pathname) {
  const headers = new Headers(response.headers);
  if (response.ok || response.status === 304) {
    if (IMMUTABLE_ASSET.test(pathname)) headers.set("cache-control", "public, max-age=31536000, immutable");
    else if (LONG_LIVED_ASSET.test(pathname))
      headers.set("cache-control", "public, max-age=2592000, stale-while-revalidate=86400");
    else if (SHORT_LIVED_ASSET.test(pathname))
      headers.set("cache-control", "public, max-age=3600, stale-while-revalidate=86400");
  }
  const type = headers.get("content-type") || "";
  if (type.startsWith("text/html") && !(headers.get("link") || "").includes("/llms.txt"))
    headers.set("link", [headers.get("link"), LLMS_LINK].filter(Boolean).join(", "));
  if (/^text\/(html|css|plain)|javascript/.test(type) && !/charset/i.test(type)) {
    headers.set("content-type", `${type}; charset=utf-8`);
  }
  return withSecurityHeaders(
    new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  );
}

function lazy(load, name) {
  return async (...args) => (await load())[name](...args);
}

const siteFeatures = (env) => ({ referrals: referralsOn(env) });

const app = new Hono();
const platformPages = () => import("./routes/platform-pages.js");

const load_audits = () => import("./routes/audits.js");
const createAuditSchedule = lazy(load_audits, "createAuditSchedule");
const deleteAuditSchedule = lazy(load_audits, "deleteAuditSchedule");
const updateScheduleClients = lazy(load_audits, "updateScheduleClients");
const getAuditJob = lazy(load_audits, "getAuditJob");
const listAuditSchedules = lazy(load_audits, "listAuditSchedules");
const processAuditJob = lazy(load_audits, "processAuditJob");
const renderedFixture = lazy(load_audits, "renderedFixture");
const runPrivateAudit = lazy(load_audits, "runPrivateAudit");
const load_large_crawls = () => import("./routes/large-crawls.js");
const apiClaimLargeRenderedCrawlBatch = lazy(load_large_crawls, "apiClaimLargeRenderedCrawlBatch");
const apiCreateLargeRenderedCrawl = lazy(load_large_crawls, "apiCreateLargeRenderedCrawl");
const apiGetLargeRenderedCrawl = lazy(load_large_crawls, "apiGetLargeRenderedCrawl");
const apiLargeCrawlIssueCsv = lazy(load_large_crawls, "apiLargeCrawlIssueCsv");
const apiListLargeRenderedCrawls = lazy(load_large_crawls, "apiListLargeRenderedCrawls");
const apiMarkLargeRenderedCrawlReadyToMerge = lazy(load_large_crawls, "apiMarkLargeRenderedCrawlReadyToMerge");
const apiProcessLargeRenderedCrawlBatch = lazy(load_large_crawls, "apiProcessLargeRenderedCrawlBatch");
const apiRetryLargeRenderedCrawl = lazy(load_large_crawls, "apiRetryLargeRenderedCrawl");
const apiSaveLargeRenderedCrawlBatchProof = lazy(load_large_crawls, "apiSaveLargeRenderedCrawlBatchProof");
const claimLargeRenderedCrawlBatch = lazy(load_large_crawls, "claimLargeRenderedCrawlBatch");
const createLargeRenderedCrawl = lazy(load_large_crawls, "createLargeRenderedCrawl");
const getLargeRenderedCrawl = lazy(load_large_crawls, "getLargeRenderedCrawl");
const largeCrawlIssueCsv = lazy(load_large_crawls, "largeCrawlIssueCsv");
const listLargeRenderedCrawls = lazy(load_large_crawls, "listLargeRenderedCrawls");
const markLargeRenderedCrawlReadyToMerge = lazy(load_large_crawls, "markLargeRenderedCrawlReadyToMerge");
const processLargeRenderedCrawlBatch = lazy(load_large_crawls, "processLargeRenderedCrawlBatch");
const retryLargeRenderedCrawl = lazy(load_large_crawls, "retryLargeRenderedCrawl");
const saveLargeRenderedCrawlBatchProof = lazy(load_large_crawls, "saveLargeRenderedCrawlBatchProof");
const storeLargeCrawlFrontierChunk = lazy(load_large_crawls, "storeLargeCrawlFrontierChunk");

const load_admin_metrics = () => import("./routes/admin-metrics.js");
const load_paywall = () => import("./routes/paywall.js");
const getPaywallVariants = lazy(load_paywall, "getPaywallVariants");
const pricingWithExperiments = lazy(load_paywall, "pricingWithExperiments");
const getRevenueMetrics = lazy(load_admin_metrics, "getRevenueMetrics");
const load_fix_kit = () => import("./routes/fix-kit.js");
const downloadFixKit = lazy(load_fix_kit, "downloadFixKit");
const getFixKit = lazy(load_fix_kit, "getFixKit");
const load_autopilot = () => import("./routes/autopilot.js");
const autopilotSettings = lazy(load_autopilot, "autopilotSettings");
const load_health = () => import("./routes/health.js");
const getDeepHealth = lazy(load_health, "getDeepHealth");
const load_reviewer_access = () => import("./routes/reviewer-access.js");
const grantReviewerAccess = lazy(load_reviewer_access, "grantReviewerAccess");
const revokeReviewerAccess = lazy(load_reviewer_access, "revokeReviewerAccess");
const load_shopify_app = () => import("./routes/shopify-app.js");
const finishShopifyInstall = lazy(load_shopify_app, "finishShopifyInstall");
const launchShopifyApp = lazy(load_shopify_app, "launchShopifyApp");
const load_live_tools = () => import("./routes/live-tools.js");
const runLiveTool = lazy(load_live_tools, "runLiveTool");
const load_log_analysis = () => import("./routes/log-analysis.js");
const analyzeReportLogs = lazy(load_log_analysis, "analyzeReportLogs");
const load_competitor_playbook = () => import("./routes/competitor-playbook.js");
const apiGetCompetitorPlaybook = lazy(load_competitor_playbook, "apiGetCompetitorPlaybook");
const apiUploadCompetitorPlaybook = lazy(load_competitor_playbook, "apiUploadCompetitorPlaybook");
const getCompetitorPlaybook = lazy(load_competitor_playbook, "getCompetitorPlaybook");
const uploadCompetitorPlaybook = lazy(load_competitor_playbook, "uploadCompetitorPlaybook");
const load_content_score = () => import("./routes/content-score.js");
const apiCreateContentBrief = lazy(load_content_score, "apiCreateContentBrief");
const apiDraftCheck = lazy(load_content_score, "apiDraftCheck");
const apiCustomiseContentBrief = lazy(load_content_score, "apiCustomiseContentBrief");
const apiGetContentBrief = lazy(load_content_score, "apiGetContentBrief");
const apiListContentBriefs = lazy(load_content_score, "apiListContentBriefs");
const apiScoreContentDraft = lazy(load_content_score, "apiScoreContentDraft");
const apiSaveContentDraft = lazy(load_content_score, "apiSaveContentDraft");
const apiContentDraftHistory = lazy(load_content_score, "apiContentDraftHistory");
const getContentScores = lazy(load_content_score, "getContentScores");
const postReportContentBrief = lazy(load_content_score, "postReportContentBrief");
const scoreContent = lazy(load_content_score, "scoreContent");
const load_site_migration = () => import("./routes/site-migration.js");
const buildSiteMigration = lazy(load_site_migration, "buildSiteMigration");
const pushShopifyRedirects = lazy(load_site_migration, "pushShopifyRedirects");
const load_post_stack = () => import("./routes/post-stack.js");
const apiPostStacks = lazy(load_post_stack, "apiPostStacks");
const reportPostStacks = lazy(load_post_stack, "reportPostStacks");
const load_post_publish = () => import("./routes/post-publish.js");
const finishLinkedinPublishConnect = lazy(load_post_publish, "finishLinkedinPublishConnect");
const postPublishAccounts = lazy(load_post_publish, "postPublishAccounts");
const load_rank_devices = () => import("./routes/rank-devices.js");
const apiRankDevices = lazy(load_rank_devices, "apiRankDevices");
const reportRankDevices = lazy(load_rank_devices, "reportRankDevices");
const load_rank_keywords = () => import("./routes/rank-keywords.js");
const apiRankKeywords = lazy(load_rank_keywords, "apiRankKeywords");
const reportRankKeywords = lazy(load_rank_keywords, "reportRankKeywords");
const load_content_inventory = () => import("./routes/content-inventory.js");
const apiContentInventory = lazy(load_content_inventory, "apiContentInventory");
const reportContentInventory = lazy(load_content_inventory, "reportContentInventory");
const load_rank_import = () => import("./routes/rank-import.js");
const apiRankImport = lazy(load_rank_import, "apiRankImport");
const postReportRankImport = lazy(load_rank_import, "postReportRankImport");
const load_fan_out = () => import("./routes/fan-out.js");
const getReportFanOut = lazy(load_fan_out, "getReportFanOut");
const runReportFanOut = lazy(load_fan_out, "runReportFanOut");
const load_report_translation = () => import("./routes/report-translation.js");
const getReportTranslation = lazy(load_report_translation, "getReportTranslation");
const runReportTranslation = lazy(load_report_translation, "runReportTranslation");
const load_ad_copy = () => import("./routes/ad-copy.js");
const runReportAdCopy = lazy(load_ad_copy, "runReportAdCopy");
const runReportAdDraft = lazy(load_ad_copy, "runReportAdDraft");
const runReportAdsChanges = lazy(load_ad_copy, "runReportAdsChanges");
const load_ui_translation = () => import("./routes/ui-translation.js");
const getUiTranslation = lazy(load_ui_translation, "getUiTranslation");
const listUiLanguages = lazy(load_ui_translation, "listUiLanguages");
const load_billing = () => import("./routes/billing.js");
const getBillingSummary = lazy(load_billing, "getBillingSummary");
const finishShopifyCharge = lazy(load_billing, "finishShopifyCharge");
const getFixPackPricingPreview = lazy(load_billing, "getFixPackPricingPreview");
const getPublicPlanPricing = lazy(load_billing, "getPublicPlanPricing");
const handleDodoWebhook = lazy(load_billing, "handleDodoWebhook");
const openBillingPortal = lazy(load_billing, "openBillingPortal");
const requestFixPack = lazy(load_billing, "requestFixPack");
const requestAgencyCheckout = lazy(load_billing, "requestAgencyCheckout");
const requestMonitoringCheckout = lazy(load_billing, "requestMonitoringCheckout");
const requestRepairSprintCheckout = lazy(load_billing, "requestRepairSprintCheckout");
const load_answer_model_compare = () => import("./routes/answer-model-compare.js");
const compareModelsAdmin = lazy(load_answer_model_compare, "compareModelsAdmin");
const checkFixPackPayment = lazy(() => import("./lib/payment-reconcile.js"), "checkFixPackPayment");
const load_admin = () => import("./routes/admin.js");
const admin = {
  createAdminBetaSession: lazy(load_admin, "createAdminBetaSession"),
  getAdminSummary: lazy(load_admin, "getAdminSummary"),
  getFunnelSummary: lazy(load_admin, "getFunnelSummary"),
  exportLeadsCsv: lazy(load_admin, "exportLeadsCsv"),
  createInvite: lazy(load_admin, "createInvite"),
  updateFixRequestAdmin: lazy(load_admin, "updateFixRequestAdmin"),
  deleteAccountAdmin: lazy(load_admin, "deleteAccountAdmin"),
  exportSubjectAdmin: lazy(load_admin, "exportSubjectAdmin"),
  eraseSubjectAdmin: lazy(load_admin, "eraseSubjectAdmin"),
  sendTestOpsAlert: lazy(load_admin, "sendTestOpsAlert"),
  sendAdminTestAlert: lazy(load_admin, "sendAdminTestAlert")
};
const load_packaging = () => import("./routes/packaging.js");
const packaging = {
  getDataAllowance: lazy(load_packaging, "getDataAllowance"),
  getBillingExtras: lazy(load_packaging, "getBillingExtras"),
  requestAddonCheckout: lazy(load_packaging, "requestAddonCheckout"),
  createNonprofitRequest: lazy(load_packaging, "createNonprofitRequest"),
  listDiscountRequests: lazy(load_packaging, "listDiscountRequests"),
  approveDiscountRequest: lazy(load_packaging, "approveDiscountRequest"),
  declineDiscountRequest: lazy(load_packaging, "declineDiscountRequest")
};
const load_email_health = () => import("./routes/email-health.js");
const emailHealthRoutes = {
  getEmailHealth: lazy(load_email_health, "getEmailHealth"),
  changeEmailSuppression: lazy(load_email_health, "changeEmailSuppression")
};
const load_shopify_refunds = () => import("./routes/shopify-refunds.js");
const shopifyRefunds = {
  listShopifyPurchases: lazy(load_shopify_refunds, "listShopifyPurchases"),
  recordShopifyRefund: lazy(load_shopify_refunds, "recordShopifyRefund")
};
const load_heard_about = () => import("./routes/heard-about.js");
const heardAbout = {
  getHeardAbout: lazy(load_heard_about, "getHeardAbout"),
  saveHeardAbout: lazy(load_heard_about, "saveHeardAbout")
};
const load_account = () => import("./routes/account.js");
const account = {
  getAccountSummary: lazy(load_account, "getAccountSummary"),
  deleteOwnAccount: lazy(load_account, "deleteOwnAccount"),
  exportOwnAccount: lazy(load_account, "exportOwnAccount"),
  getAuditLog: lazy(load_account, "getAuditLog"),
  getRegionalSettings: lazy(load_account, "getRegionalSettings"),
  saveRegionalSettings: lazy(load_account, "saveRegionalSettings"),
  saveEmailLanguage: lazy(load_account, "saveEmailLanguage"),
  getSearchTermSharing: lazy(load_account, "getSearchTermSharing"),
  saveSearchTermSharing: lazy(load_account, "saveSearchTermSharing"),
  listReports: lazy(load_account, "listReports")
};
const load_email_preferences = () => import("./routes/email-preferences.js");
const emailPreferences = {
  getEmailPreferences: lazy(load_email_preferences, "getEmailPreferences"),
  saveEmailPreferences: lazy(load_email_preferences, "saveEmailPreferences"),
  showMarketingUnsubscribe: lazy(load_email_preferences, "showMarketingUnsubscribe"),
  confirmMarketingUnsubscribe: lazy(load_email_preferences, "confirmMarketingUnsubscribe"),
  showTeamDueUnsubscribe: lazy(load_email_preferences, "showTeamDueUnsubscribe"),
  confirmTeamDueUnsubscribe: lazy(load_email_preferences, "confirmTeamDueUnsubscribe"),
  showUnsubscribe: lazy(load_email_preferences, "showUnsubscribe"),
  confirmUnsubscribe: lazy(load_email_preferences, "confirmUnsubscribe"),
  showClientUnsubscribe: lazy(load_email_preferences, "showClientUnsubscribe"),
  confirmClientUnsubscribe: lazy(load_email_preferences, "confirmClientUnsubscribe"),
  showReviewUnsubscribe: lazy(load_email_preferences, "showReviewUnsubscribe"),
  confirmReviewUnsubscribe: lazy(load_email_preferences, "confirmReviewUnsubscribe"),
  apiGetLinkAlerts: lazy(load_email_preferences, "apiGetLinkAlerts"),
  apiUpdateLinkAlerts: lazy(load_email_preferences, "apiUpdateLinkAlerts")
};
const load_email_change = () => import("./routes/email-change.js");
const emailChange = {
  startEmailChange: lazy(load_email_change, "startEmailChange"),
  showEmailChange: lazy(load_email_change, "showEmailChange"),
  finishEmailChange: lazy(load_email_change, "finishEmailChange"),
  showEmailChangeCancel: lazy(load_email_change, "showEmailChangeCancel"),
  finishEmailChangeCancel: lazy(load_email_change, "finishEmailChangeCancel")
};
const load_badges = () => import("./routes/badges.js");
const badges = {
  getScoreBadgeForReport: lazy(load_badges, "getScoreBadgeForReport"),
  createScoreBadge: lazy(load_badges, "createScoreBadge"),
  revokeScoreBadge: lazy(load_badges, "revokeScoreBadge"),
  serveBadgeSvg: lazy(load_badges, "serveBadgeSvg"),
  serveScoreCard: lazy(load_badges, "serveScoreCard"),
  showScorePage: lazy(load_badges, "showScorePage")
};
const load_google = () => import("./routes/google.js");
const google = {
  getGoogleStatus: lazy(load_google, "getGoogleStatus"),
  startGoogleConnect: lazy(load_google, "startGoogleConnect"),
  finishGoogleConnect: lazy(load_google, "finishGoogleConnect"),
  getGoogleProperties: lazy(load_google, "getGoogleProperties"),
  getGooglePlatforms: lazy(load_google, "getGooglePlatforms"),
  saveGoogleSiteLink: lazy(load_google, "saveGoogleSiteLink"),
  deleteGoogleConnection: lazy(load_google, "deleteGoogleConnection")
};
const load_roadmap = () => import("./routes/roadmap.js");
const roadmap = {
  listRoadmapAdmin: lazy(load_roadmap, "listRoadmapAdmin"),
  createRoadmapItem: lazy(load_roadmap, "createRoadmapItem"),
  updateRoadmapItem: lazy(load_roadmap, "updateRoadmapItem"),
  deleteRoadmapItem: lazy(load_roadmap, "deleteRoadmapItem"),
  showRoadmap: lazy(load_roadmap, "showRoadmap"),
  voteRoadmap: lazy(load_roadmap, "voteRoadmap")
};
const load_bing_webmaster = () => import("./routes/bing-webmaster.js");
const bingWebmaster = {
  getBingWebmasterStatus: lazy(load_bing_webmaster, "getBingWebmasterStatus"),
  saveBingWebmasterKey: lazy(load_bing_webmaster, "saveBingWebmasterKey"),
  deleteBingWebmasterConnection: lazy(load_bing_webmaster, "deleteBingWebmasterConnection")
};
const load_microsoft_ads = () => import("./routes/microsoft-ads.js");
const microsoftAds = {
  getMicrosoftAdsStatus: lazy(load_microsoft_ads, "getMicrosoftAdsStatus"),
  startMicrosoftAdsConnect: lazy(load_microsoft_ads, "startMicrosoftAdsConnect"),
  finishMicrosoftAdsConnect: lazy(load_microsoft_ads, "finishMicrosoftAdsConnect"),
  deleteMicrosoftAdsConnection: lazy(load_microsoft_ads, "deleteMicrosoftAdsConnection")
};
const load_openai_ads = () => import("./routes/openai-ads.js");
const openaiAds = {
  getOpenaiAdsStatus: lazy(load_openai_ads, "getOpenaiAdsStatus"),
  saveOpenaiAdsKey: lazy(load_openai_ads, "saveOpenaiAdsKey"),
  deleteOpenaiAdsKey: lazy(load_openai_ads, "deleteOpenaiAdsKey")
};
const load_github = () => import("./routes/github.js");
const github = {
  listFixPullRequests: lazy(load_github, "listFixPullRequests"),
  createFixPullRequest: lazy(load_github, "createFixPullRequest"),
  getGitHubConnection: lazy(load_github, "getGitHubConnection"),
  startGitHubConnect: lazy(load_github, "startGitHubConnect"),
  finishGitHubConnect: lazy(load_github, "finishGitHubConnect"),
  disconnectGitHub: lazy(load_github, "disconnectGitHub")
};
const load_gitlab = () => import("./routes/gitlab.js");
const gitlab = {
  listGitLabMergeRequests: lazy(load_gitlab, "listGitLabMergeRequests"),
  createGitLabMergeRequest: lazy(load_gitlab, "createGitLabMergeRequest")
};
const load_channels = () => import("./routes/channels.js");
const channels = {
  getChannels: lazy(load_channels, "getChannels"),
  startChannelConnect: lazy(load_channels, "startChannelConnect"),
  disconnectChannel: lazy(load_channels, "disconnectChannel"),
  finishChannelConnect: lazy(load_channels, "finishChannelConnect"),
  getEtsyAudit: lazy(load_channels, "getEtsyAudit"),
  getAmazonAudit: lazy(load_channels, "getAmazonAudit"),
  getPinterestPages: lazy(load_channels, "getPinterestPages"),
  getYouTubeChannel: lazy(load_channels, "getYouTubeChannel")
};
const load_ai_fixes = () => import("./routes/ai-fixes.js");
const aiFixes = {
  getAiFixes: lazy(load_ai_fixes, "getAiFixes"),
  generateAiFixes: lazy(load_ai_fixes, "generateAiFixes"),
  reviewAiFixes: lazy(load_ai_fixes, "reviewAiFixes"),
  startSchemaFromUrl: lazy(load_ai_fixes, "startSchemaFromUrl"),
  getGoldenPages: lazy(load_ai_fixes, "getGoldenPages"),
  askReportAssistant: lazy(load_ai_fixes, "askReportAssistant")
};
const load_meta_templates = () => import("./routes/meta-templates.js");
const metaTemplates = {
  getMetaTemplates: lazy(load_meta_templates, "getMetaTemplates"),
  saveMetaTemplates: lazy(load_meta_templates, "saveMetaTemplates")
};
const load_cms_connect_more = () => import("./routes/cms-connect-more.js");
const cmsConnectMore = {
  startHubSpotConnection: lazy(load_cms_connect_more, "startHubSpotConnection"),
  finishHubSpotConnection: lazy(load_cms_connect_more, "finishHubSpotConnection"),
  startWixConnection: lazy(load_cms_connect_more, "startWixConnection"),
  finishWixConnection: lazy(load_cms_connect_more, "finishWixConnection"),
  connectWithToken: lazy(load_cms_connect_more, "connectWithToken")
};
const load_redirects = () => import("./routes/redirects.js");
const redirectRoutes = {
  apiTraceRedirect: lazy(load_redirects, "apiTraceRedirect"),
  apiListRedirects: lazy(load_redirects, "apiListRedirects"),
  apiPreviewRedirect: lazy(load_redirects, "apiPreviewRedirect"),
  apiSetRedirect: lazy(load_redirects, "apiSetRedirect")
};
const load_power_links = () => import("./routes/power-links.js");
const getPowerLinks = lazy(load_power_links, "getPowerLinks");
const load_cms_fixes = () => import("./routes/cms-fixes.js");
const cmsFixes = {
  listFixConnections: lazy(load_cms_fixes, "listFixConnections"),
  deleteFixConnection: lazy(load_cms_fixes, "deleteFixConnection"),
  getUninstallCheck: lazy(load_cms_fixes, "getUninstallCheck"),
  revertAllFixes: lazy(load_cms_fixes, "revertAllFixes"),
  startWordPressConnection: lazy(load_cms_fixes, "startWordPressConnection"),
  finishWordPressConnection: lazy(load_cms_fixes, "finishWordPressConnection"),
  startShopifyConnection: lazy(load_cms_fixes, "startShopifyConnection"),
  finishShopifyConnection: lazy(load_cms_fixes, "finishShopifyConnection"),
  startWebflowConnection: lazy(load_cms_fixes, "startWebflowConnection"),
  finishWebflowConnection: lazy(load_cms_fixes, "finishWebflowConnection"),
  shopifyWebhook: lazy(load_cms_fixes, "shopifyWebhook"),
  downloadWordPressPlugin: lazy(load_cms_fixes, "downloadWordPressPlugin"),
  wordPressPluginUpdateInfo: lazy(load_cms_fixes, "wordPressPluginUpdateInfo"),
  getCmsFixes: lazy(load_cms_fixes, "getCmsFixes"),
  previewCmsFixes: lazy(load_cms_fixes, "previewCmsFixes"),
  applyCmsFixes: lazy(load_cms_fixes, "applyCmsFixes"),
  rollbackCmsFix: lazy(load_cms_fixes, "rollbackCmsFix"),
  verifyCmsFix: lazy(load_cms_fixes, "verifyCmsFix")
};
const load_proof = () => import("./routes/proof.js");
const proof = {
  md: lazy(load_proof, "md"),
  getProof: lazy(load_proof, "getProof"),
  saveGoal: lazy(load_proof, "saveGoal"),
  startSplitTest: lazy(load_proof, "startSplitTest"),
  endSplitTest: lazy(load_proof, "endSplitTest")
};
const load_wordpress_site = () => import("./routes/wordpress-site.js");
const wordpressSite = {
  getWordPressSite: lazy(load_wordpress_site, "getWordPressSite"),
  saveWordPressRedirects: lazy(load_wordpress_site, "saveWordPressRedirects"),
  saveWordPressSiteSchema: lazy(load_wordpress_site, "saveWordPressSiteSchema"),
  saveWordPressSettings: lazy(load_wordpress_site, "saveWordPressSettings"),
  getWordPressDashboard: lazy(load_wordpress_site, "getWordPressDashboard")
};
const load_audit_widget = () => import("./routes/audit-widget.js");
const auditWidget = {
  getAuditWidget: lazy(load_audit_widget, "getAuditWidget"),
  createAuditWidget: lazy(load_audit_widget, "createAuditWidget"),
  revokeAuditWidget: lazy(load_audit_widget, "revokeAuditWidget"),
  showWidgetPage: lazy(load_audit_widget, "showWidgetPage"),
  runWidgetCheck: lazy(load_audit_widget, "runWidgetCheck")
};
const load_agency = () => import("./routes/agency.js");
const agency = {
  listAgencyClients: lazy(load_agency, "listAgencyClients"),
  updateAgencyClient: lazy(load_agency, "updateAgencyClient"),
  getAgencyWorkLog: lazy(load_agency, "getAgencyWorkLog"),
  addAgencyWorkNote: lazy(load_agency, "addAgencyWorkNote"),
  addPortalUser: lazy(load_agency, "addPortalUser"),
  removePortalUser: lazy(load_agency, "removePortalUser"),
  listProspects: lazy(load_agency, "listProspects"),
  startProspects: lazy(load_agency, "startProspects"),
  listProposals: lazy(load_agency, "listProposals"),
  revokeProposal: lazy(load_agency, "revokeProposal"),
  answerProposal: lazy(load_agency, "answerProposal"),
  getWidgetSettings: lazy(load_agency, "getWidgetSettings"),
  saveWidgetSettings: lazy(load_agency, "saveWidgetSettings"),
  createProposal: lazy(load_agency, "createProposal"),
  getClientSummary: lazy(load_agency, "getClientSummary"),
  runClientSummary: lazy(load_agency, "runClientSummary"),
  updateClientSummary: lazy(load_agency, "updateClientSummary"),
  sendReportToClientsNow: lazy(load_agency, "sendReportToClientsNow"),
  showProposal: lazy(load_agency, "showProposal"),
  clientPortal: lazy(load_agency, "clientPortal"),
  processProspect: lazy(load_agency, "processProspect")
};
const load_agency_api = () => import("./routes/agency-api.js");
const agencyApi = {
  apiListClients: lazy(load_agency_api, "apiListClients"),
  apiUpdateClient: lazy(load_agency_api, "apiUpdateClient"),
  apiGetClientLog: lazy(load_agency_api, "apiGetClientLog"),
  apiAddClientLog: lazy(load_agency_api, "apiAddClientLog"),
  apiSetClientReport: lazy(load_agency_api, "apiSetClientReport"),
  apiListPortalUsers: lazy(load_agency_api, "apiListPortalUsers"),
  apiAddPortalUser: lazy(load_agency_api, "apiAddPortalUser"),
  apiRemovePortalUser: lazy(load_agency_api, "apiRemovePortalUser"),
  apiCreateIntakeLink: lazy(load_agency_api, "apiCreateIntakeLink"),
  apiRevokeProposal: lazy(load_agency_api, "apiRevokeProposal"),
  apiRevokeShare: lazy(load_agency_api, "apiRevokeShare"),
  apiListProspects: lazy(load_agency_api, "apiListProspects"),
  apiStartProspects: lazy(load_agency_api, "apiStartProspects"),
  apiFindLeads: lazy(load_agency_api, "apiFindLeads"),
  apiListProposals: lazy(load_agency_api, "apiListProposals"),
  apiCreateProposal: lazy(load_agency_api, "apiCreateProposal"),
  apiListShares: lazy(load_agency_api, "apiListShares"),
  apiCreateShare: lazy(load_agency_api, "apiCreateShare"),
  apiGetClientSummary: lazy(load_agency_api, "apiGetClientSummary"),
  apiDraftClientSummary: lazy(load_agency_api, "apiDraftClientSummary"),
  apiEditClientSummary: lazy(load_agency_api, "apiEditClientSummary"),
  apiSendToClients: lazy(load_agency_api, "apiSendToClients")
};
const load_agency_leads = () => import("./routes/agency-leads.js");
const agencyLeads = { findLeads: lazy(load_agency_leads, "findLeads") };
const load_social_leads = () => import("./routes/social-leads.js");
const socialLeads = lazy(load_social_leads, "socialLeads");
const load_bulk = () => import("./routes/bulk.js");
const bulk = { bulkUpdate: lazy(load_bulk, "bulkUpdate") };
const load_push = () => import("./routes/push.js");
const push = {
  getPushSettings: lazy(load_push, "getPushSettings"),
  savePushSubscription: lazy(load_push, "savePushSubscription"),
  deletePushSubscription: lazy(load_push, "deletePushSubscription"),
  testPush: lazy(load_push, "testPush")
};
const load_comments = () => import("./routes/comments.js");
const comments = {
  listComments: lazy(load_comments, "listComments"),
  addComment: lazy(load_comments, "addComment"),
  deleteComment: lazy(load_comments, "deleteComment")
};
const load_tours = () => import("./routes/tours.js");
const tours = { listTours: lazy(load_tours, "listTours"), markTourSeen: lazy(load_tours, "markTourSeen") };
const load_saved_views = () => import("./routes/saved-views.js");
const savedViews = {
  listSavedViews: lazy(load_saved_views, "listSavedViews"),
  createSavedView: lazy(load_saved_views, "createSavedView"),
  deleteSavedView: lazy(load_saved_views, "deleteSavedView")
};
const load_agency_onboarding = () => import("./routes/agency-onboarding.js");
const onboarding = {
  setClientAccess: lazy(load_agency_onboarding, "setClientAccess"),
  createIntakeLink: lazy(load_agency_onboarding, "createIntakeLink"),
  dismissIntake: lazy(load_agency_onboarding, "dismissIntake"),
  getSenderSettings: lazy(load_agency_onboarding, "getSenderSettings"),
  saveSenderSettings: lazy(load_agency_onboarding, "saveSenderSettings"),
  verifySender: lazy(load_agency_onboarding, "verifySender"),
  getPeerBenchmark: lazy(load_agency_onboarding, "getPeerBenchmark"),
  intakePage: lazy(load_agency_onboarding, "intakePage")
};
const load_mcp_oauth = () => import("./routes/mcp-oauth.js");
const mcpOAuth = {
  protectedResourceMetadata: lazy(load_mcp_oauth, "protectedResourceMetadata"),
  authorizationServerMetadata: lazy(load_mcp_oauth, "authorizationServerMetadata"),
  openAiAppsChallenge: lazy(load_mcp_oauth, "openAiAppsChallenge"),
  oauthPreflight: lazy(load_mcp_oauth, "oauthPreflight"),
  registerClient: lazy(load_mcp_oauth, "registerClient"),
  exchangeToken: lazy(load_mcp_oauth, "exchangeToken"),
  authorizePage: lazy(load_mcp_oauth, "authorizePage"),
  approveAuthorize: lazy(load_mcp_oauth, "approveAuthorize"),
  resumeAuthorize: lazy(load_mcp_oauth, "resumeAuthorize"),
  pendingAuthorize: lazy(load_mcp_oauth, "pendingAuthorize"),
  switchAuthorizeAccount: lazy(load_mcp_oauth, "switchAuthorizeAccount")
};
const load_extension = () => import("./routes/extension.js");
const extensionApi = {
  extensionPreflight: lazy(load_extension, "extensionPreflight"),
  getExtensionPage: lazy(load_extension, "getExtensionPage"),
  reviewExtensionFix: lazy(load_extension, "reviewExtensionFix"),
  recheckExtensionPage: lazy(load_extension, "recheckExtensionPage")
};
const load_search_console_api = () => import("./routes/search-console-api.js");
const searchConsoleApi = {
  apiGscProperties: lazy(load_search_console_api, "apiGscProperties"),
  apiGscSitemaps: lazy(load_search_console_api, "apiGscSitemaps"),
  apiGscOpportunities: lazy(load_search_console_api, "apiGscOpportunities"),
  apiGscIntent: lazy(load_search_console_api, "apiGscIntent"),
  apiGscQuery: lazy(load_search_console_api, "apiGscQuery"),
  apiGscInspect: lazy(load_search_console_api, "apiGscInspect"),
  apiGscSubmitSitemap: lazy(load_search_console_api, "apiGscSubmitSitemap")
};
const load_bing_api = () => import("./routes/bing-api.js");
const bingApi = {
  apiBingSites: lazy(load_bing_api, "apiBingSites"),
  apiBingQueries: lazy(load_bing_api, "apiBingQueries"),
  apiBingPages: lazy(load_bing_api, "apiBingPages"),
  apiBingTraffic: lazy(load_bing_api, "apiBingTraffic"),
  apiBingCrawlIssues: lazy(load_bing_api, "apiBingCrawlIssues"),
  apiBingUrlInfo: lazy(load_bing_api, "apiBingUrlInfo"),
  apiBingSubmitUrls: lazy(load_bing_api, "apiBingSubmitUrls"),
  apiBingSitemaps: lazy(load_bing_api, "apiBingSitemaps"),
  apiBingSubmitSitemap: lazy(load_bing_api, "apiBingSubmitSitemap"),
  apiBingAiCitations: lazy(load_bing_api, "apiBingAiCitations")
};
const load_passkeys = () => import("./routes/passkeys.js");
const passkeys = {
  passkeyLoginOptions: lazy(load_passkeys, "passkeyLoginOptions"),
  passkeyLogin: lazy(load_passkeys, "passkeyLogin"),
  passkeyRegisterOptions: lazy(load_passkeys, "passkeyRegisterOptions"),
  registerPasskey: lazy(load_passkeys, "registerPasskey"),
  renamePasskey: lazy(load_passkeys, "renamePasskey"),
  deletePasskey: lazy(load_passkeys, "deletePasskey"),
  getAccountSecurity: lazy(load_passkeys, "getAccountSecurity"),
  revokeSession: lazy(load_passkeys, "revokeSession"),
  revokeAllSessions: lazy(load_passkeys, "revokeAllSessions")
};
const load_ip_allowlist = () => import("./routes/ip-allowlist.js");
const ipAllowlist = {
  getIpAllowlist: lazy(load_ip_allowlist, "getIpAllowlist"),
  saveIpAllowlist: lazy(load_ip_allowlist, "saveIpAllowlist")
};
const load_workspace_security = () => import("./routes/workspace-security.js");
const workspaceSecurity = {
  getTeamSignIn: lazy(load_workspace_security, "getTeamSignIn"),
  saveTeamSignIn: lazy(load_workspace_security, "saveTeamSignIn"),
  decideHeldPasskey: lazy(load_workspace_security, "decideHeldPasskey")
};
const load_sso = () => import("./routes/sso.js");
const sso = {
  getSsoProviders: lazy(load_sso, "getSsoProviders"),
  getSsoSettings: lazy(load_sso, "getSsoSettings"),
  saveSsoSettings: lazy(load_sso, "saveSsoSettings"),
  verifySsoDomain: lazy(load_sso, "verifySsoDomain"),
  startSso: lazy(load_sso, "startSso"),
  finishSso: lazy(load_sso, "finishSso")
};
const load_reports = () => import("./routes/reports.js");
const reports = {
  getTeamMembers: lazy(load_reports, "getTeamMembers"),
  createTeamMember: lazy(load_reports, "createTeamMember"),
  updateTeamMember: lazy(load_reports, "updateTeamMember"),
  revokeTeamMember: lazy(load_reports, "revokeTeamMember"),
  listMyFixes: lazy(load_reports, "listMyFixes"),
  listWorkspaces: lazy(load_reports, "listWorkspaces"),
  switchWorkspace: lazy(load_reports, "switchWorkspace"),
  answerTeamInvite: lazy(load_reports, "answerTeamInvite"),
  getReportCollaboration: lazy(load_reports, "getReportCollaboration"),
  compareReports: lazy(load_reports, "compareReports"),
  saveReportCollaboration: lazy(load_reports, "saveReportCollaboration"),
  changeIgnoredIssue: lazy(load_reports, "changeIgnoredIssue"),
  contentPolicy: lazy(load_reports, "contentPolicy"),
  updateRepairProposalApproval: lazy(load_reports, "updateRepairProposalApproval"),
  getSavedReport: lazy(load_reports, "getSavedReport")
};
const load_crawler_hits = () => import("./routes/crawler-hits.js");
const crawlerHits = {
  createCrawlerBeacon: lazy(load_crawler_hits, "createCrawlerBeacon"),
  getCrawlerHits: lazy(load_crawler_hits, "getCrawlerHits"),
  analyzeBingAiExport: lazy(load_crawler_hits, "analyzeBingAiExport"),
  ingestCrawlerHits: lazy(load_crawler_hits, "ingestCrawlerHits")
};
const load_real_visitors = () => import("./routes/real-visitors.js");
const realVisitors = {
  createRumKey: lazy(load_real_visitors, "createRumKey"),
  getRealVisitors: lazy(load_real_visitors, "getRealVisitors"),
  ingestRealVisitor: lazy(load_real_visitors, "ingestRealVisitor"),
  rumPreflight: lazy(load_real_visitors, "rumPreflight"),
  rumScript: lazy(load_real_visitors, "rumScript")
};
const load_clarity = () => import("./routes/clarity.js");
const clarity = {
  getReportClarity: lazy(load_clarity, "getReportClarity"),
  connectReportClarity: lazy(load_clarity, "connectReportClarity"),
  syncReportClarity: lazy(load_clarity, "syncReportClarity"),
  deleteReportClarity: lazy(load_clarity, "deleteReportClarity"),
  apiGetClarity: lazy(load_clarity, "apiGetClarity")
};
const load_ai_traffic_api = () => import("./routes/ai-traffic-api.js");
const aiTrafficApi = {
  apiGetAiCrawlers: lazy(load_ai_traffic_api, "apiGetAiCrawlers"),
  apiGetAiReferrals: lazy(load_ai_traffic_api, "apiGetAiReferrals")
};
const load_editor_ai_visibility = () => import("./routes/editor-ai-visibility.js");
const editorAiVisibility = {
  getEditorAiVisibility: lazy(load_editor_ai_visibility, "getEditorAiVisibility"),
  apiGetEditorAiVisibility: lazy(load_editor_ai_visibility, "apiGetEditorAiVisibility")
};
const load_ai_search_performance = () => import("./routes/ai-search-performance.js");
const aiSearchPerformance = {
  getAiSearchPerformance: lazy(load_ai_search_performance, "getAiSearchPerformance"),
  postAiSearchPerformance: lazy(load_ai_search_performance, "postAiSearchPerformance"),
  deleteAiSearchPerformance: lazy(load_ai_search_performance, "deleteAiSearchPerformance"),
  apiGetAiSearchPerformance: lazy(load_ai_search_performance, "apiGetAiSearchPerformance"),
  apiPostAiSearchPerformance: lazy(load_ai_search_performance, "apiPostAiSearchPerformance"),
  apiDeleteAiSearchPerformance: lazy(load_ai_search_performance, "apiDeleteAiSearchPerformance")
};
const load_page_search = () => import("./routes/page-search.js");
const pageSearch = { searchPages: lazy(load_page_search, "searchPages") };
const load_site_notes = () => import("./routes/site-notes.js");
const siteNotes = {
  getSiteNotes: lazy(load_site_notes, "getSiteNotes"),
  postSiteNote: lazy(load_site_notes, "postSiteNote"),
  removeSiteNote: lazy(load_site_notes, "removeSiteNote"),
  apiGetSiteNotes: lazy(load_site_notes, "apiGetSiteNotes"),
  apiPostSiteNote: lazy(load_site_notes, "apiPostSiteNote"),
  apiRemoveSiteNote: lazy(load_site_notes, "apiRemoveSiteNote")
};
const load_ai_fix_verdict = () => import("./routes/ai-fix-verdict.js");
const aiFixVerdict = {
  getAiFixVerdicts: lazy(load_ai_fix_verdict, "getAiFixVerdicts"),
  apiGetAiFixVerdicts: lazy(load_ai_fix_verdict, "apiGetAiFixVerdicts")
};
const load_site_segments = () => import("./routes/site-segments.js");
const siteSegments = {
  getSiteSegments: lazy(load_site_segments, "getSiteSegments"),
  putSiteSegments: lazy(load_site_segments, "putSiteSegments"),
  apiGetSiteSegments: lazy(load_site_segments, "apiGetSiteSegments"),
  apiPutSiteSegments: lazy(load_site_segments, "apiPutSiteSegments")
};
const load_site_profile = () => import("./routes/site-profile.js");
const siteProfile = {
  getSiteProfile: lazy(load_site_profile, "getSiteProfile"),
  putSiteProfile: lazy(load_site_profile, "putSiteProfile"),
  apiGetSiteProfile: lazy(load_site_profile, "apiGetSiteProfile"),
  apiPutSiteProfile: lazy(load_site_profile, "apiPutSiteProfile")
};
const load_site_settings = () => import("./routes/site-settings.js");
const siteSettings = {
  apiGetSiteSettings: lazy(load_site_settings, "apiGetSiteSettings"),
  apiUpdateSiteSettings: lazy(load_site_settings, "apiUpdateSiteSettings")
};
const load_callrail = () => import("./routes/callrail.js");
const callrail = {
  getCallRail: lazy(load_callrail, "getCallRail"),
  checkCallRail: lazy(load_callrail, "checkCallRail"),
  saveCallRail: lazy(load_callrail, "saveCallRail"),
  syncCallRailNow: lazy(load_callrail, "syncCallRailNow"),
  deleteCallRail: lazy(load_callrail, "deleteCallRail"),
  reportCallRail: lazy(load_callrail, "reportCallRail")
};
const load_integrations = () => import("./routes/integrations.js");
const integrations = {
  listTrackers: lazy(load_integrations, "listTrackers"),
  saveTracker: lazy(load_integrations, "saveTracker"),
  deleteTracker: lazy(load_integrations, "deleteTracker"),
  listTrackerPushes: lazy(load_integrations, "listTrackerPushes"),
  pushToTracker: lazy(load_integrations, "pushToTracker"),
  createReportFeed: lazy(load_integrations, "createReportFeed"),
  revokeReportFeed: lazy(load_integrations, "revokeReportFeed"),
  serveReportFeed: lazy(load_integrations, "serveReportFeed")
};
const load_analytics_sources = () => import("./routes/analytics-sources.js");
const analyticsSources = {
  listSources: lazy(load_analytics_sources, "listSources"),
  saveSource: lazy(load_analytics_sources, "saveSource"),
  deleteSource: lazy(load_analytics_sources, "deleteSource")
};
const load_bigquery = () => import("./routes/bigquery.js");
const bigquery = {
  getBigQueryExport: lazy(load_bigquery, "getBigQueryExport"),
  saveBigQueryExport: lazy(load_bigquery, "saveBigQueryExport"),
  deleteBigQueryExport: lazy(load_bigquery, "deleteBigQueryExport"),
  exportBigQueryNow: lazy(load_bigquery, "exportBigQueryNow")
};
const load_deploy_hooks = () => import("./routes/deploy-hooks.js");
const deployHooks = {
  getDeployHook: lazy(load_deploy_hooks, "getDeployHook"),
  createDeployHook: lazy(load_deploy_hooks, "createDeployHook"),
  saveDeploySecret: lazy(load_deploy_hooks, "saveDeploySecret"),
  deleteDeployHook: lazy(load_deploy_hooks, "deleteDeployHook"),
  receiveDeployHook: lazy(load_deploy_hooks, "receiveDeployHook")
};
const load_gohighlevel = () => import("./routes/gohighlevel.js");
const highLevel = {
  getHighLevel: lazy(load_gohighlevel, "getHighLevel"),
  startHighLevelConnect: lazy(load_gohighlevel, "startHighLevelConnect"),
  finishHighLevelConnect: lazy(load_gohighlevel, "finishHighLevelConnect"),
  listHighLevelPipelines: lazy(load_gohighlevel, "listHighLevelPipelines"),
  saveHighLevelLocation: lazy(load_gohighlevel, "saveHighLevelLocation"),
  pushHighLevelSummary: lazy(load_gohighlevel, "pushHighLevelSummary"),
  deleteHighLevelLocation: lazy(load_gohighlevel, "deleteHighLevelLocation"),
  highLevelWebhook: lazy(load_gohighlevel, "highLevelWebhook")
};
const load_link_opportunities = () => import("./routes/link-opportunities.js");
const linkOpportunities = {
  getReportLinkOpportunities: lazy(load_link_opportunities, "getReportLinkOpportunities"),
  saveReportOutreach: lazy(load_link_opportunities, "saveReportOutreach"),
  reportLinkOutreach: lazy(load_link_opportunities, "reportLinkOutreach"),
  apiGetLinkOpportunities: lazy(load_link_opportunities, "apiGetLinkOpportunities"),
  apiSaveOutreach: lazy(load_link_opportunities, "apiSaveOutreach")
};
const load_data_assets = () => import("./routes/data-assets.js");
const dataAssets = {
  getReportDataAssets: lazy(load_data_assets, "getReportDataAssets"),
  apiGetDataAssets: lazy(load_data_assets, "apiGetDataAssets")
};
const load_outreach_mail = () => import("./routes/outreach-mail.js");
const outreachMail = {
  getMailbox: lazy(load_outreach_mail, "getMailbox"),
  startMailboxConnect: lazy(load_outreach_mail, "startMailboxConnect"),
  finishMailboxConnect: lazy(load_outreach_mail, "finishMailboxConnect"),
  disconnectMailbox: lazy(load_outreach_mail, "disconnectMailbox"),
  writeTemplate: lazy(load_outreach_mail, "writeTemplate"),
  removeTemplate: lazy(load_outreach_mail, "removeTemplate"),
  sendReportOutreach: lazy(load_outreach_mail, "sendReportOutreach"),
  getReportOutreachMessages: lazy(load_outreach_mail, "getReportOutreachMessages")
};
const load_do_not_contact = () => import("./routes/do-not-contact.js");
const doNotContact = {
  getDoNotContact: lazy(load_do_not_contact, "getDoNotContact"),
  checkDoNotContact: lazy(load_do_not_contact, "checkDoNotContact"),
  addToDoNotContact: lazy(load_do_not_contact, "addToDoNotContact"),
  removeFromDoNotContact: lazy(load_do_not_contact, "removeFromDoNotContact"),
  apiGetDoNotContact: lazy(load_do_not_contact, "apiGetDoNotContact"),
  apiCheckDoNotContact: lazy(load_do_not_contact, "apiCheckDoNotContact"),
  apiAddToDoNotContact: lazy(load_do_not_contact, "apiAddToDoNotContact"),
  apiRemoveFromDoNotContact: lazy(load_do_not_contact, "apiRemoveFromDoNotContact")
};
const load_gbp_posts = () => import("./routes/gbp-posts.js");
const gbpPosts = {
  getReportGbpPosts: lazy(load_gbp_posts, "getReportGbpPosts"),
  createReportGbpPost: lazy(load_gbp_posts, "createReportGbpPost"),
  cancelReportGbpPost: lazy(load_gbp_posts, "cancelReportGbpPost")
};
const load_gbp_edits = () => import("./routes/gbp-edits.js");
const gbpEdits = {
  getReportGbpEdits: lazy(load_gbp_edits, "getReportGbpEdits"),
  searchReportGbpCategories: lazy(load_gbp_edits, "searchReportGbpCategories"),
  getReportGbpAttributes: lazy(load_gbp_edits, "getReportGbpAttributes"),
  getReportGbpLinks: lazy(load_gbp_edits, "getReportGbpLinks"),
  previewReportGbpEdit: lazy(load_gbp_edits, "previewReportGbpEdit"),
  applyReportGbpEdit: lazy(load_gbp_edits, "applyReportGbpEdit"),
  resolveReportGoogleUpdate: lazy(load_gbp_edits, "resolveReportGoogleUpdate"),
  undoReportGbpEdit: lazy(load_gbp_edits, "undoReportGbpEdit")
};
const load_review_replies = () => import("./routes/review-replies.js");
const reviewReplies = {
  getReportReviews: lazy(load_review_replies, "getReportReviews"),
  draftReportReviewReplies: lazy(load_review_replies, "draftReportReviewReplies"),
  getReportReviewThemes: lazy(load_review_replies, "getReportReviewThemes"),
  runReportReviewThemes: lazy(load_review_replies, "runReportReviewThemes"),
  postReportReviewReply: lazy(load_review_replies, "postReportReviewReply"),
  getReportReviewWatch: lazy(load_review_replies, "getReportReviewWatch"),
  putReportReviewWatch: lazy(load_review_replies, "putReportReviewWatch"),
  undoReportAutoReply: lazy(load_review_replies, "undoReportAutoReply")
};
const load_local_report = () => import("./routes/local-report.js");
const localReport = {
  getGbpPerformance: lazy(load_local_report, "getGbpPerformance"),
  getLocalGrid: lazy(load_local_report, "getLocalGrid")
};
const load_review_requests = () => import("./routes/review-requests.js");
const load_local_baseline = () => import("./routes/local-baseline.js");
const load_amazon_search = () => import("./routes/amazon-search.js");
const amazonSearch = {
  get: lazy(load_amazon_search, "getAmazonSearch"),
  save: lazy(load_amazon_search, "saveAmazonSearch"),
  check: lazy(load_amazon_search, "checkAmazonSearch")
};
const localBaseline = {
  get: lazy(load_local_baseline, "getLocalBaseline"),
  save: lazy(load_local_baseline, "saveLocalBaseline")
};
const reviewRequests = {
  saveSmsSender: lazy(load_review_requests, "saveSmsSender"),
  removeSmsSender: lazy(load_review_requests, "removeSmsSender"),
  followReviewLink: lazy(load_review_requests, "followReviewLink"),
  getReportReviewRequests: lazy(load_review_requests, "getReportReviewRequests"),
  sendReportReviewRequests: lazy(load_review_requests, "sendReportReviewRequests"),
  cancelReportReviewRequests: lazy(load_review_requests, "cancelReportReviewRequests")
};
const load_review_sources = () => import("./routes/review-sources.js");
const reviewSources = {
  startFacebookConnect: lazy(load_review_sources, "startFacebookConnect"),
  finishFacebookConnect: lazy(load_review_sources, "finishFacebookConnect"),
  removeFacebook: lazy(load_review_sources, "removeFacebook"),
  startTrustpilotConnect: lazy(load_review_sources, "startTrustpilotConnect"),
  finishTrustpilotConnect: lazy(load_review_sources, "finishTrustpilotConnect"),
  removeTrustpilot: lazy(load_review_sources, "removeTrustpilot"),
  getReportReviewSources: lazy(load_review_sources, "getReportReviewSources"),
  putReportReviewSource: lazy(load_review_sources, "putReportReviewSource"),
  replyReportSourceReview: lazy(load_review_sources, "replyReportSourceReview"),
  deleteReportReviewSource: lazy(load_review_sources, "deleteReportReviewSource")
};
const load_keyword_trends = () => import("./routes/keyword-trends.js");
const keywordTrends = {
  getReportKeywordTrends: lazy(load_keyword_trends, "getReportKeywordTrends"),
  apiGetKeywordTrends: lazy(load_keyword_trends, "apiGetKeywordTrends")
};
const load_serp_insights = () => import("./routes/serp-insights.js");
const serpInsights = {
  getReportSerpInsights: lazy(load_serp_insights, "getReportSerpInsights"),
  saveReportSerpSettings: lazy(load_serp_insights, "saveReportSerpSettings"),
  apiGetSerpInsights: lazy(load_serp_insights, "apiGetSerpInsights"),
  apiSaveSerpSettings: lazy(load_serp_insights, "apiSaveSerpSettings"),
  apiGetTagRules: lazy(load_serp_insights, "apiGetTagRules")
};
const load_rank_depth = () => import("./routes/rank-depth.js");
const rankDepth = {
  getReportRankDepth: lazy(load_rank_depth, "getReportRankDepth"),
  saveReportRankDepth: lazy(load_rank_depth, "saveReportRankDepth"),
  apiGetRankDepth: lazy(load_rank_depth, "apiGetRankDepth"),
  apiSaveRankDepth: lazy(load_rank_depth, "apiSaveRankDepth")
};
const load_research = () => import("./routes/research.js");
const research = {
  getResearchStatus: lazy(load_research, "getResearchStatus"),
  postKeywordResearch: lazy(load_research, "postKeywordResearch"),
  postKeywordGap: lazy(load_research, "postKeywordGap"),
  postKeywordMetrics: lazy(load_research, "postKeywordMetrics"),
  postSerpResults: lazy(load_research, "postSerpResults"),
  postCompetitorAds: lazy(load_research, "postCompetitorAds"),
  postBacklinkDepth: lazy(load_research, "postBacklinkDepth"),
  apiKeywordResearch: lazy(load_research, "apiKeywordResearch"),
  apiBacklinkDepth: lazy(load_research, "apiBacklinkDepth"),
  apiKeywordGap: lazy(load_research, "apiKeywordGap"),
  apiFindCompetitors: lazy(load_research, "apiFindCompetitors"),
  apiKeywordMetrics: lazy(load_research, "apiKeywordMetrics"),
  apiSerpResults: lazy(load_research, "apiSerpResults"),
  apiCompetitorAds: lazy(load_research, "apiCompetitorAds")
};
const load_ai_visibility = () => import("./routes/ai-visibility.js");
const aiVisibility = {
  getAiVisibility: lazy(load_ai_visibility, "getAiVisibility"),
  createAiVisibilitySite: lazy(load_ai_visibility, "createAiVisibilitySite"),
  getAiVisibilitySite: lazy(load_ai_visibility, "getAiVisibilitySite"),
  getAiVisibilityIdeas: lazy(load_ai_visibility, "getAiVisibilityIdeas"),
  getAiFollowUps: lazy(load_ai_visibility, "getAiFollowUps"),
  trackAiFollowUp: lazy(load_ai_visibility, "trackAiFollowUp"),
  getAiVisibilityTopics: lazy(load_ai_visibility, "getAiVisibilityTopics"),
  getAiVisibilityConsensus: lazy(load_ai_visibility, "getAiVisibilityConsensus"),
  getAiVisibilitySentiment: lazy(load_ai_visibility, "getAiVisibilitySentiment"),
  getAiVisibilityCitedSources: lazy(load_ai_visibility, "getAiVisibilityCitedSources"),
  getAiPromptVolumes: lazy(load_ai_visibility, "getAiPromptVolumes"),
  lookupAiMentions: lazy(load_ai_visibility, "lookupAiMentions"),
  updateAiVisibilitySite: lazy(load_ai_visibility, "updateAiVisibilitySite"),
  runAiVisibilitySiteNow: lazy(load_ai_visibility, "runAiVisibilitySiteNow"),
  deleteAiVisibilitySite: lazy(load_ai_visibility, "deleteAiVisibilitySite"),
  getAiVisibilityTrend: lazy(load_ai_visibility, "getAiVisibilityTrend"),
  exploreAiVisibility: lazy(load_ai_visibility, "exploreAiVisibility")
};
const load_repair_agent = () => import("./routes/repair-agent.js");
const repairAgent = {
  getRepairQueue: lazy(load_repair_agent, "getRepairQueue"),
  saveRepairQueue: lazy(load_repair_agent, "saveRepairQueue"),
  createRepairAction: lazy(load_repair_agent, "createRepairAction"),
  getRepairActionImplementationPack: lazy(load_repair_agent, "getRepairActionImplementationPack"),
  getRepairActionProofReceipt: lazy(load_repair_agent, "getRepairActionProofReceipt"),
  updateRepairAction: lazy(load_repair_agent, "updateRepairAction")
};
const load_developer_api = () => import("./routes/developer-api.js");
const developerApi = {
  getDeveloperApiSummary: lazy(load_developer_api, "getDeveloperApiSummary"),
  createDeveloperApiToken: lazy(load_developer_api, "createDeveloperApiToken"),
  updateDeveloperApiToken: lazy(load_developer_api, "updateDeveloperApiToken"),
  revokeDeveloperApiToken: lazy(load_developer_api, "revokeDeveloperApiToken"),
  createDeveloperWebhook: lazy(load_developer_api, "createDeveloperWebhook"),
  updateDeveloperWebhook: lazy(load_developer_api, "updateDeveloperWebhook"),
  revokeDeveloperWebhook: lazy(load_developer_api, "revokeDeveloperWebhook"),
  rotateDeveloperWebhookSecret: lazy(load_developer_api, "rotateDeveloperWebhookSecret"),
  apiPageCheck: lazy(load_developer_api, "apiPageCheck"),
  apiGetUsage: lazy(load_developer_api, "apiGetUsage"),
  apiListProjects: lazy(load_developer_api, "apiListProjects"),
  apiLinkProfile: lazy(load_developer_api, "apiLinkProfile"),
  apiCreateProject: lazy(load_developer_api, "apiCreateProject"),
  apiCreateProjectsBulk: lazy(load_developer_api, "apiCreateProjectsBulk"),
  apiListAudits: lazy(load_developer_api, "apiListAudits"),
  apiLookerAudits: lazy(load_developer_api, "apiLookerAudits"),
  apiLookerAiVisibility: lazy(load_developer_api, "apiLookerAiVisibility"),
  apiLookerAiTraffic: lazy(load_developer_api, "apiLookerAiTraffic"),
  apiLookerRankings: lazy(load_developer_api, "apiLookerRankings"),
  apiLookerLocal: lazy(load_developer_api, "apiLookerLocal"),
  apiLookerBusinessProfile: lazy(load_developer_api, "apiLookerBusinessProfile"),
  apiLookerReviewThemes: lazy(load_developer_api, "apiLookerReviewThemes"),
  apiCreateWebhook: lazy(load_developer_api, "apiCreateWebhook"),
  apiUpdateWebhook: lazy(load_developer_api, "apiUpdateWebhook"),
  apiRevokeWebhook: lazy(load_developer_api, "apiRevokeWebhook"),
  apiCreateAudit: lazy(load_developer_api, "apiCreateAudit"),
  apiGetAudit: lazy(load_developer_api, "apiGetAudit"),
  apiDeleteAudit: lazy(load_developer_api, "apiDeleteAudit"),
  apiGetAuditIssues: lazy(load_developer_api, "apiGetAuditIssues"),
  apiGetAuditReport: lazy(load_developer_api, "apiGetAuditReport"),
  apiCompareAudits: lazy(load_developer_api, "apiCompareAudits"),
  apiGetPaidAds: lazy(load_developer_api, "apiGetPaidAds"),
  apiWriteAdCopy: lazy(load_developer_api, "apiWriteAdCopy"),
  apiAskAudit: lazy(load_developer_api, "apiAskAudit"),
  apiApplyAdsChanges: lazy(load_developer_api, "apiApplyAdsChanges"),
  apiPublishAdDraft: lazy(load_developer_api, "apiPublishAdDraft"),
  apiGetRepairQueue: lazy(load_developer_api, "apiGetRepairQueue"),
  apiSaveRepairQueue: lazy(load_developer_api, "apiSaveRepairQueue"),
  apiCreateRepairAction: lazy(load_developer_api, "apiCreateRepairAction"),
  apiGetRepairActionImplementationPack: lazy(load_developer_api, "apiGetRepairActionImplementationPack"),
  apiGetRepairActionProofReceipt: lazy(load_developer_api, "apiGetRepairActionProofReceipt"),
  apiUpdateRepairAction: lazy(load_developer_api, "apiUpdateRepairAction")
};
const load_shares = () => import("./routes/shares.js");
const shares = {
  getReportBranding: lazy(load_shares, "getReportBranding"),
  saveReportBranding: lazy(load_shares, "saveReportBranding"),
  listReportDomains: lazy(load_shares, "listReportDomains"),
  createReportDomain: lazy(load_shares, "createReportDomain"),
  verifyReportDomain: lazy(load_shares, "verifyReportDomain"),
  revokeReportDomain: lazy(load_shares, "revokeReportDomain"),
  revokeReportShare: lazy(load_shares, "revokeReportShare"),
  listReportShares: lazy(load_shares, "listReportShares"),
  createReportShare: lazy(load_shares, "createReportShare"),
  getPrivateReportPdf: lazy(load_shares, "getPrivateReportPdf"),
  getReportDomainChallenge: lazy(load_shares, "getReportDomainChallenge"),
  unlockClientReport: lazy(load_shares, "unlockClientReport"),
  getClientReportPdf: lazy(load_shares, "getClientReportPdf"),
  getClientReport: lazy(load_shares, "getClientReport")
};
const load_content_briefs = () => import("./routes/content-briefs.js");
const contentBriefs = {
  listSiteBriefs: lazy(load_content_briefs, "listSiteBriefs"),
  planSiteBrief: lazy(load_content_briefs, "planSiteBrief"),
  getSiteBrief: lazy(load_content_briefs, "getSiteBrief"),
  updateSiteBrief: lazy(load_content_briefs, "updateSiteBrief"),
  deleteSiteBrief: lazy(load_content_briefs, "deleteSiteBrief"),
  saveSiteBriefDraft: lazy(load_content_briefs, "saveSiteBriefDraft"),
  getSiteBriefDrafts: lazy(load_content_briefs, "getSiteBriefDrafts"),
  shareSiteBrief: lazy(load_content_briefs, "shareSiteBrief"),
  getSharedBrief: lazy(load_content_briefs, "getSharedBrief"),
  saveSharedBriefDraft: lazy(load_content_briefs, "saveSharedBriefDraft"),
  getSharedBriefDrafts: lazy(load_content_briefs, "getSharedBriefDrafts"),
  scoreSharedBrief: lazy(load_content_briefs, "scoreSharedBrief")
};
const load_feedback = () => import("./routes/feedback.js");
const feedback = {
  showFeedback: lazy(load_feedback, "showFeedback"),
  saveFeedback: lazy(load_feedback, "saveFeedback"),
  showCancelFeedback: lazy(load_feedback, "showCancelFeedback"),
  saveCancelFeedback: lazy(load_feedback, "saveCancelFeedback"),
  listFeedback: lazy(load_feedback, "listFeedback"),
  approveFeedback: lazy(load_feedback, "approveFeedback")
};
const load_subscription_payments = () => import("./routes/subscription-payments.js");
const subscriptionPaymentRoutes = {
  subscriptionPayments: lazy(load_subscription_payments, "subscriptionPayments"),
  subscriptionReceipt: lazy(load_subscription_payments, "subscriptionReceipt")
};
const load_retention = () => import("./routes/retention.js");
const retention = {
  billingLifecycle: lazy(load_retention, "billingLifecycle"),
  cancelPlan: lazy(load_retention, "cancelPlan"),
  acceptSaveOffer: lazy(load_retention, "acceptSaveOffer"),
  keepPlan: lazy(load_retention, "keepPlan"),
  resumePlan: lazy(load_retention, "resumePlan")
};

const mcpRoutes = () => import("./routes/mcp.js");
const agentDeskRoutes = () => import("./routes/agent-desk.js");
const apiReferenceRoutes = () => import("./routes/api-reference.js");
const mcpEndpoint = lazy(mcpRoutes, "mcpEndpoint");
const mcpServerCard = lazy(mcpRoutes, "mcpServerCard");
const agentDeskOwner = lazy(agentDeskRoutes, "agentDeskOwner");
const agentDeskPublic = lazy(agentDeskRoutes, "agentDeskPublic");
const apiGetAgentDesk = lazy(agentDeskRoutes, "apiGetAgentDesk");
const ownAgentDesk = lazy(agentDeskRoutes, "ownAgentDesk");

const TIMED_PATH = (pathname) => pathname === "/mcp" || API_PREFIXES.some((prefix) => pathname.startsWith(prefix));

app.use("*", async (c, next) => {
  const { pathname } = new URL(c.req.url);
  if (!TIMED_PATH(pathname)) return next();
  const started = performance.now();
  await next();
  const totalMs = performance.now() - started;
  if (c.res.status === 101) return;
  const headers = new Headers(c.res.headers);
  headers.append("server-timing", serverTimingHeader(totalMs, dbTimeOf(c.req.raw)));
  const timed = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers });
  c.res = undefined;
  c.res = timed;
  const ctx = executionContext(c);
  const db = c.env?.WAITLIST_DB;
  const route = routeKey(c.req.method, routePath(c, -1));
  if (ctx?.waitUntil && db && shouldSample(route)) ctx.waitUntil(recordLatency(db, route, totalMs));
});

app.use("*", async (c, next) => {
  await next();
  if (!isOwnPrivatePath(new URL(c.req.url).pathname) || !c.res || c.res.status === 101) return;
  if (/\bnoindex\b|\bnone\b/i.test(c.res.headers.get("x-robots-tag") || "")) return;
  const headers = new Headers(c.res.headers);
  headers.set("x-robots-tag", "noindex, nofollow");
  const marked = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers });
  c.res = undefined;
  c.res = marked;
});

app.use("*", async (c, next) => {
  await next();
  if (!c.res || c.res.status !== 200) return;
  if (!noindexPaths(siteFeatures(c.env)).includes(new URL(c.req.url).pathname)) return;
  const headers = new Headers(c.res.headers);
  headers.set("x-robots-tag", "noindex, follow");
  const marked = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers });
  c.res = undefined;
  c.res = marked;
});

const LIVE_COPY_TYPES = /^text\/(html|plain|markdown)/;

app.use("*", async (c, next) => {
  await next();
  if (c.req.method !== "GET" || !c.res || c.res.status !== 200) return;
  if (!LIVE_COPY_TYPES.test(c.res.headers.get("content-type") || "")) return;
  if (liveCmsNames(c.env).length === 3 && reportDomainsOn(c.env)) return;
  if (STREAMED_PAGES.has(c.res)) return;
  const text = await c.res.clone().text();
  const live = withLiveReportDomainClaims(withLiveCmsClaims(text, c.env), c.env);
  if (live === text) return;
  const headers = new Headers(c.res.headers);
  headers.delete("content-length");
  const rewritten = new Response(live, { status: c.res.status, statusText: c.res.statusText, headers });
  c.res = undefined;
  c.res = rewritten;
});

app.use("*", async (c, next) => {
  await next();
  const nonced = await withScriptNonce(c.res);
  if (nonced === c.res) return;
  c.res = undefined;
  c.res = nonced;
});

app.use("*", async (c, next) => {
  const preview = previewLook(c.req.raw);
  c.set("look", preview.look);
  await next();
  if (preview.look !== "new" && !preview.cookie) return;
  if (c.req.method !== "GET" || !c.res || !(c.res.headers.get("content-type") || "").startsWith("text/html")) return;
  const text = c.res.body ? await c.res.clone().text() : "";
  const switchable = hasLookSwitch(text);
  if (!switchable && !preview.cookie) return;
  const html =
    preview.look === "new"
      ? withServerLook(text, { final: c.get("lookFinal") === true, origin: new URL(c.req.url).origin })
      : text;
  const headers = new Headers(c.res.headers);
  headers.delete("content-length");
  headers.set("cache-control", "private, no-cache");
  headers.append("vary", "Cookie");
  if (preview.cookie)
    headers.append("set-cookie", lookCookieHeader(preview.cookie, new URL(c.req.url).protocol === "https:"));
  const previewed = new Response(c.res.body ? html : null, {
    status: c.res.status,
    statusText: c.res.statusText,
    headers
  });
  c.res = undefined;
  c.res = previewed;
});

app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (url.hostname.toLowerCase() === `www.${CANONICAL_HOST}`) {
    return new Response(null, {
      status: 301,
      headers: secureHeaders({ Location: `${CANONICAL_ORIGIN}${url.pathname}${url.search}` })
    });
  }
  return next();
});

app.use("*", async (c, next) => {
  if (!maintenanceOn(c.env) || openDuringMaintenance(new URL(c.req.url).pathname)) return next();
  return maintenanceResponse(c.req.raw, c.env);
});

const INTERNAL_HEADERS = ["cf-ipcountry", "accept-language", "user-agent"];

function renderEnglishPage(env, origin, sourceHeaders = new Headers()) {
  return (path) => {
    const headers = new Headers({ accept: "text/html" });
    for (const name of INTERNAL_HEADERS) if (sourceHeaders.get(name)) headers.set(name, sourceHeaders.get(name));
    return app.fetch(new Request(`${origin}${path}`, { headers }), env, {
      waitUntil() {},
      passThroughOnException() {}
    });
  };
}

for (const path of LOCALIZED_PATHS) {
  app.use(path, async (c, next) => {
    await next();
    if (c.req.method !== "GET") return;
    const updated = await withPageHreflang(c.res, c.env, originOf(c), path);
    if (updated === c.res) return;
    c.res = undefined;
    c.res = updated;
  });
}

for (const lang of LOCALES) {
  app.get(`/${lang}`, async (c) =>
    (await isLocalizedPageReady(c.env, lang, "/")) ? c.redirect(`/${lang}/`, 301) : c.notFound()
  );
  for (const path of LOCALIZED_PATHS) {
    app.get(localizedPath(lang, path), async (c) => {
      const origin = originOf(c);
      const response = await localizedPageResponse({
        env: c.env,
        origin,
        lang,
        path,
        renderEnglish: renderEnglishPage(c.env, origin, c.req.raw.headers)
      });
      return response || c.notFound();
    });
  }
}

const JSON_BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

app.use("/v1/*", async (c, next) => {
  await next();
  const spent = apiRateLimits.get(c.req.raw);
  if (spent && unitRefundedFor(c.res.status)) {
    await refundApiKeyUnit(c.env, spent);
    if (spent.used) spent.used -= 1;
  }
  if (!spent?.limit || c.res.status === 101) return;
  const headers = new Headers(c.res.headers);
  for (const [name, value] of Object.entries(rateLimitHeaders(spent))) headers.set(name, value);
  const limited = new Response(c.res.body, { status: c.res.status, statusText: c.res.statusText, headers });
  c.res = undefined;
  c.res = limited;
});

app.use("/v1/*", async (c, next) => {
  await next();
  const covered = await coverageResponse(c.env, c.req.raw, c.res).catch(() => c.res);
  if (covered === c.res) return;
  c.res = undefined;
  c.res = covered;
});

app.use("/api/*", async (c, next) => {
  await next();
  const pattern = routePath(c, -1);
  const key = `${c.req.method} ${pattern}`;
  if (!AUDITED_ROUTES.has(key) || !c.env?.WAITLIST_DB) return;
  const segments = new URL(c.req.url).pathname.split("/");
  const params = Object.fromEntries(
    pattern
      .split("/")
      .map((part, index) => [part, segments[index]])
      .filter(([part]) => part.startsWith(":"))
      .map(([part, value]) => [part.slice(1), decodeURIComponent(value || "")])
  );
  await auditRouteResponse(c.env, c.req.raw, key, params, c.res);
});

app.use("/api/*", async (c, next) => sameSiteFormRefusal(c.req.raw, c.env) || next());

app.use("*", async (c, next) => {
  const { pathname } = new URL(c.req.url);
  if (
    JSON_BODY_METHODS.has(c.req.method) &&
    API_PREFIXES.some((prefix) => pathname.startsWith(prefix)) &&
    pathname !== "/api/webhooks/dodo" &&
    pathname !== "/api/webhooks/shopify" &&
    pathname !== "/api/webhooks/gohighlevel" &&
    (c.req.header("content-type") || "").toLowerCase().includes("application/json")
  ) {
    const text = await c.req.raw.clone().text();
    if (text.trim()) {
      try {
        JSON.parse(text);
      } catch {
        return json({ error: "The request body is not valid JSON. Send a JSON object." }, 400);
      }
    }
  }
  return next();
});

app.get("/api/health", (c) =>
  jsonNoStore({
    ok: true,
    service: "seo-fix-kit",
    runtime: "cloudflare-worker",
    browserRun: Boolean(c.env.BROWSER),
    waitlistDb: Boolean(c.env.WAITLIST_DB),
    emailNotifications: isEmailConfigured(c.env),
    maintenance: maintenanceOn(c.env),
    version: VERSION,
    build: {
      sha: c.env.BUILD_SHA || "unknown",
      time: c.env.BUILD_TIME || "",
      versionId: c.env.VERSION_METADATA?.id || ""
    }
  })
);
/** @description What the Worker sees of a request (never the IP itself), so a front door in front of it can be
 * checked: host and scheme as received, the visitor's country and data centre, and whether a client IP arrived. */
app.get("/api/edge-check", (c) => {
  const url = new URL(c.req.url);
  const cf = /** @type {{ country?: string, colo?: string, asn?: number } | undefined} */ (c.req.raw.cf);
  return jsonNoStore({
    host: url.hostname,
    https: url.protocol === "https:",
    country: cf?.country || null,
    colo: cf?.colo || null,
    asn: cf?.asn || null,
    clientIp: Boolean(c.req.header("cf-connecting-ip"))
  });
});
app.get("/api/status", route(status.getStatusJson));
app.all("/api/deep-health", route(getDeepHealth));
app.get("/api/health/cron", route(getCronHealth));
app.post("/api/ops/report", route(recordOpsReport));
app.post("/api/ops/test-alert", route(admin.sendTestOpsAlert));

app.post("/api/waitlist", route(access.joinWaitlist));
app.get("/api/support/answers", route(support.getSupportAnswers));
app.post("/api/support/messages", route(support.postSupportMessage));
app.post("/api/support/answers/shown", route(support.postAnswersShown));
app.get("/support/csat/:token", route(support.showSupportCsat));
app.post("/support/csat/:token", route(support.saveSupportCsat));
app.post("/api/access/request", route(access.requestAccessLink));
app.post("/api/access/verify", route(access.verifyAccessLink));
app.post("/api/access/verify-code", route(access.verifyAccessCode));
app.get("/api/sso/providers", route(sso.getSsoProviders));
app.get("/api/sso/settings", route(sso.getSsoSettings));
app.post("/api/sso/settings", route(sso.saveSsoSettings));
app.post("/api/sso/verify", route(sso.verifySsoDomain));
app.post("/api/access/track", route(access.recordAccessBeacon));
app.post("/api/beta/login", route(access.betaLogin));
app.get("/api/beta/session", route(access.betaSession));
app.post("/api/beta/logout", route(access.betaLogout));
app.post("/api/passkeys/login/options", route(passkeys.passkeyLoginOptions));
app.post("/api/passkeys/login", route(passkeys.passkeyLogin));
app.post("/api/passkeys/register/options", route(passkeys.passkeyRegisterOptions));
app.post("/api/passkeys/register", route(passkeys.registerPasskey));
app.patch("/api/passkeys/:id", route(passkeys.renamePasskey));
app.delete("/api/passkeys/:id", route(passkeys.deletePasskey));
app.get("/api/account/security", route(passkeys.getAccountSecurity));
app.post("/api/account/sessions/revoke", route(passkeys.revokeSession));
app.post("/api/account/sessions/revoke-all", route(passkeys.revokeAllSessions));
app.get("/api/account/ip-allowlist", route(ipAllowlist.getIpAllowlist));
app.put("/api/account/ip-allowlist", route(ipAllowlist.saveIpAllowlist));
app.get("/api/account/team-sign-in", route(workspaceSecurity.getTeamSignIn));
app.put("/api/account/team-sign-in", route(workspaceSecurity.saveTeamSignIn));
app.post("/api/account/team-sign-in/passkeys/:id", route(workspaceSecurity.decideHeldPasskey));
app.get("/api/search/pages", route(pageSearch.searchPages));
app.get("/api/sites", route(access.listSiteClaims));
app.post("/api/sites/claim", route(access.createSiteClaim));
app.post("/api/sites/claim-bulk", route(access.createSiteClaimsBulk));
app.post("/api/sites/verify", route(access.verifySiteClaim));
app.delete("/api/sites/:host", route(access.removeSite));
app.get("/api/sites/:host/notes", route(siteNotes.getSiteNotes));
app.get("/api/sites/:host/ai-fix-verdicts", route(aiFixVerdict.getAiFixVerdicts));
app.get("/api/sites/:host/ai-search-performance", route(aiSearchPerformance.getAiSearchPerformance));
app.post("/api/sites/:host/ai-search-performance", route(aiSearchPerformance.postAiSearchPerformance));
app.delete("/api/sites/:host/ai-search-performance", route(aiSearchPerformance.deleteAiSearchPerformance));
app.post("/api/sites/:host/notes", route(siteNotes.postSiteNote));
app.delete("/api/sites/:host/notes/:id", route(siteNotes.removeSiteNote));
app.get("/api/sites/:host/segments", route(siteSegments.getSiteSegments));
app.put("/api/sites/:host/segments", route(siteSegments.putSiteSegments));
app.get("/api/sites/:host/profile", route(siteProfile.getSiteProfile));
app.put("/api/sites/:host/profile", route(siteProfile.putSiteProfile));
app.get("/api/google", route(google.getGoogleStatus));
app.post("/api/google/connect", route(google.startGoogleConnect));
app.get("/api/google/callback", route(google.finishGoogleConnect));
app.get("/api/google/properties", route(google.getGoogleProperties));
app.get("/api/google/platforms", route(google.getGooglePlatforms));
app.put("/api/google/sites", route(google.saveGoogleSiteLink));
app.delete("/api/google", route(google.deleteGoogleConnection));
app.get("/api/bing-webmaster", route(bingWebmaster.getBingWebmasterStatus));
app.put("/api/bing-webmaster", route(bingWebmaster.saveBingWebmasterKey));
app.delete("/api/bing-webmaster", route(bingWebmaster.deleteBingWebmasterConnection));
app.get("/api/microsoft-ads", route(microsoftAds.getMicrosoftAdsStatus));
app.post("/api/microsoft-ads/connect", route(microsoftAds.startMicrosoftAdsConnect));
app.get("/api/microsoft-ads/callback", route(microsoftAds.finishMicrosoftAdsConnect));
app.delete("/api/microsoft-ads", route(microsoftAds.deleteMicrosoftAdsConnection));
app.get("/api/openai-ads", route(openaiAds.getOpenaiAdsStatus));
app.put("/api/openai-ads", route(openaiAds.saveOpenaiAdsKey));
app.delete("/api/openai-ads", route(openaiAds.deleteOpenaiAdsKey));
app.get("/api/outreach/mailbox", route(outreachMail.getMailbox));
app.post("/api/outreach/mailbox/connect", route(outreachMail.startMailboxConnect));
app.get("/api/outreach/mailbox/callback", route(outreachMail.finishMailboxConnect));
app.delete("/api/outreach/mailbox", route(outreachMail.disconnectMailbox));
app.put("/api/review-requests/sms", route(reviewRequests.saveSmsSender));
app.delete("/api/review-requests/sms", route(reviewRequests.removeSmsSender));
app.post("/api/review-sources/facebook/connect", route(reviewSources.startFacebookConnect));
app.get("/api/review-sources/facebook/callback", route(reviewSources.finishFacebookConnect));
app.delete("/api/review-sources/facebook", route(reviewSources.removeFacebook));
app.post("/api/review-sources/trustpilot/connect", route(reviewSources.startTrustpilotConnect));
app.get("/api/review-sources/trustpilot/callback", route(reviewSources.finishTrustpilotConnect));
app.delete("/api/review-sources/trustpilot", route(reviewSources.removeTrustpilot));
app.post("/api/outreach/templates", route(outreachMail.writeTemplate));
app.delete("/api/outreach/templates/:id", route(outreachMail.removeTemplate));
app.get("/api/outreach/do-not-contact", route(doNotContact.getDoNotContact));
app.get("/api/outreach/do-not-contact/check", route(doNotContact.checkDoNotContact));
app.post("/api/outreach/do-not-contact", route(doNotContact.addToDoNotContact));
app.delete("/api/outreach/do-not-contact/:entry", route(doNotContact.removeFromDoNotContact));

app.post("/api/beta/fix-request", route(requestFixPack));
app.post("/api/beta/fix-request/check-payment", route(checkFixPackPayment));
app.post("/api/beta/monitoring-checkout", route(requestMonitoringCheckout));
app.post("/api/beta/agency-checkout", route(requestAgencyCheckout));
app.post("/api/beta/repair-sprint-checkout", route(requestRepairSprintCheckout));
app.get("/api/pricing-preview", route(getFixPackPricingPreview));
app.get("/api/public-pricing", route(getPublicPlanPricing));
app.get("/api/paywall/variants", route(getPaywallVariants));
app.get("/api/billing/data-allowance", route(packaging.getDataAllowance));
app.get("/api/billing/extras", route(packaging.getBillingExtras));
app.post("/api/billing/addon-checkout", route(packaging.requestAddonCheckout));
app.post("/api/billing/nonprofit-request", route(packaging.createNonprofitRequest));
app.get("/api/billing/summary", route(getBillingSummary));
app.post("/api/billing/portal", route(openBillingPortal));
app.get("/api/billing/lifecycle", route(retention.billingLifecycle));
app.get("/api/billing/subscription-payments", route(subscriptionPaymentRoutes.subscriptionPayments));
app.get("/api/billing/receipts/:paymentId", route(subscriptionPaymentRoutes.subscriptionReceipt));
app.post("/api/billing/cancel", route(retention.cancelPlan));
app.post("/api/billing/save", route(retention.acceptSaveOffer));
app.post("/api/billing/keep", route(retention.keepPlan));
app.post("/api/billing/resume", route(retention.resumePlan));
app.post("/api/webhooks/dodo", route(handleDodoWebhook));

app.get("/api/account/summary", route(account.getAccountSummary));
app.post("/api/account/delete", route(account.deleteOwnAccount));
app.post("/api/account/email", route(emailChange.startEmailChange));
app.get("/account/email-change", route(emailChange.showEmailChange));
app.post("/account/email-change", route(emailChange.finishEmailChange));
app.get("/account/email-change/cancel", route(emailChange.showEmailChangeCancel));
app.post("/account/email-change/cancel", route(emailChange.finishEmailChangeCancel));
app.get("/api/account/export", route(account.exportOwnAccount));
app.get("/api/account/heard-about", route(heardAbout.getHeardAbout));
app.post("/api/account/heard-about", route(heardAbout.saveHeardAbout));
app.get("/api/account/audit-log", route(account.getAuditLog));
app.get("/api/account/regional", route(account.getRegionalSettings));
app.post("/api/account/regional", route(account.saveRegionalSettings));
app.post("/api/account/email-language", route(account.saveEmailLanguage));
app.get("/api/account/search-term-sharing", route(account.getSearchTermSharing));
app.post("/api/account/search-term-sharing", route(account.saveSearchTermSharing));
app.get("/api/reports", route(account.listReports));
app.get("/api/developer", route(developerApi.getDeveloperApiSummary));
app.post("/api/developer/tokens", route(developerApi.createDeveloperApiToken));
app.patch("/api/developer/tokens/:id", route(developerApi.updateDeveloperApiToken));
app.delete("/api/developer/tokens/:id", route(developerApi.revokeDeveloperApiToken));
app.post("/api/developer/webhooks", route(developerApi.createDeveloperWebhook));
app.patch("/api/developer/webhooks/:id", route(developerApi.updateDeveloperWebhook));
app.delete("/api/developer/webhooks/:id", route(developerApi.revokeDeveloperWebhook));
app.post("/api/developer/webhooks/:id/rotate", (c) =>
  developerApi.rotateDeveloperWebhookSecret(c.req.raw, c.env, c.req.param())
);
app.get("/api/team", route(reports.getTeamMembers));
app.post("/api/team/members", route(reports.createTeamMember));
app.patch("/api/team/members/:id", route(reports.updateTeamMember));
app.delete("/api/team/members/:id", route(reports.revokeTeamMember));
app.get("/api/team/my-fixes", route(reports.listMyFixes));
app.get("/api/team/workspaces", route(reports.listWorkspaces));
app.post("/api/team/workspace", route(reports.switchWorkspace));
app.post("/api/team/invites", route(reports.answerTeamInvite));
app.get("/api/branding", route(shares.getReportBranding));
app.post("/api/branding", route(shares.saveReportBranding));
app.get("/api/report-domains", route(shares.listReportDomains));
app.post("/api/report-domains", route(shares.createReportDomain));
app.post("/api/report-domains/:id/verify", route(shares.verifyReportDomain));
app.delete("/api/report-domains/:id", route(shares.revokeReportDomain));

app.get("/api/push", route(push.getPushSettings));
app.post("/api/push/subscriptions", route(push.savePushSubscription));
app.post("/api/push/subscriptions/delete", route(push.deletePushSubscription));
app.post("/api/push/test", route(push.testPush));
app.get("/api/saved-views", route(savedViews.listSavedViews));
app.post("/api/saved-views", route(savedViews.createSavedView));
app.delete("/api/saved-views/:id", route(savedViews.deleteSavedView));
app.get("/api/account/email-preferences", route(emailPreferences.getEmailPreferences));
app.post("/api/account/email-preferences", route(emailPreferences.saveEmailPreferences));
app.get("/email/unsubscribe/:token/marketing", route(emailPreferences.showMarketingUnsubscribe));
app.post("/email/unsubscribe/:token/marketing", route(emailPreferences.confirmMarketingUnsubscribe));
app.get("/email/unsubscribe/:token/team-due", route(emailPreferences.showTeamDueUnsubscribe));
app.post("/email/unsubscribe/:token/team-due", route(emailPreferences.confirmTeamDueUnsubscribe));
app.get("/email/unsubscribe/:token", route(emailPreferences.showUnsubscribe));
app.post("/email/unsubscribe/:token", route(emailPreferences.confirmUnsubscribe));
app.get("/email/client-unsubscribe/:token", route(emailPreferences.showClientUnsubscribe));
app.post("/email/client-unsubscribe/:token", route(emailPreferences.confirmClientUnsubscribe));
app.get("/email/review-unsubscribe/:token", route(emailPreferences.showReviewUnsubscribe));
app.post("/email/review-unsubscribe/:token", route(emailPreferences.confirmReviewUnsubscribe));
app.get("/rv/:token", route(reviewRequests.followReviewLink));
app.get("/feedback/:token", route(feedback.showFeedback));
app.post("/feedback/:token", route(feedback.saveFeedback));
app.get("/cancel-feedback/:eventId", route(feedback.showCancelFeedback));
app.post("/cancel-feedback/:eventId", route(feedback.saveCancelFeedback));

app.get("/api/ai-visibility", route(aiVisibility.getAiVisibility));
app.post("/api/ai-visibility/sites", route(aiVisibility.createAiVisibilitySite));
app.get("/api/ai-visibility/sites/:id", route(aiVisibility.getAiVisibilitySite));
app.get("/api/ai-visibility/sites/:id/ideas", route(aiVisibility.getAiVisibilityIdeas));
app.get("/api/ai-visibility/sites/:id/follow-ups", route(aiVisibility.getAiFollowUps));
app.post("/api/ai-visibility/sites/:id/follow-ups/track", route(aiVisibility.trackAiFollowUp));
app.get("/api/ai-visibility/sites/:id/topics", route(aiVisibility.getAiVisibilityTopics));
app.get("/api/ai-visibility/sites/:id/consensus", route(aiVisibility.getAiVisibilityConsensus));
app.get("/api/ai-visibility/sites/:id/sentiment", route(aiVisibility.getAiVisibilitySentiment));
app.get("/api/ai-visibility/sites/:id/cited-sources", route(aiVisibility.getAiVisibilityCitedSources));
app.post("/api/ai-visibility/sites/:id/prompt-volumes", route(aiVisibility.getAiPromptVolumes));
app.post("/api/ai-visibility/mentions", route(aiVisibility.lookupAiMentions));
app.patch("/api/ai-visibility/sites/:id", route(aiVisibility.updateAiVisibilitySite));
app.post("/api/ai-visibility/sites/:id/run", route(aiVisibility.runAiVisibilitySiteNow));
app.delete("/api/ai-visibility/sites/:id", route(aiVisibility.deleteAiVisibilitySite));
app.get("/v1/ai-visibility/sites", route(aiVisibility.getAiVisibility));
app.get("/v1/ai-visibility/sites/:id", route(aiVisibility.getAiVisibilitySite));
app.get("/v1/ai-visibility/sites/:id/trend", route(aiVisibility.getAiVisibilityTrend));
app.post("/v1/ai-visibility/sites", route(aiVisibility.createAiVisibilitySite));
app.patch("/v1/ai-visibility/sites/:id", route(aiVisibility.updateAiVisibilitySite));
app.post("/v1/ai-visibility/sites/:id/run", route(aiVisibility.runAiVisibilitySiteNow));
app.post("/v1/ai-visibility/explore", route(aiVisibility.exploreAiVisibility));
app.delete("/v1/ai-visibility/sites/:id", route(aiVisibility.deleteAiVisibilitySite));
app.get("/v1/ai-visibility/sites/:id/ideas", route(aiVisibility.getAiVisibilityIdeas));
app.get("/v1/ai-visibility/sites/:id/follow-ups", route(aiVisibility.getAiFollowUps));
app.post("/v1/ai-visibility/sites/:id/follow-ups/track", route(aiVisibility.trackAiFollowUp));
app.get("/v1/ai-visibility/sites/:id/topics", route(aiVisibility.getAiVisibilityTopics));
app.get("/v1/ai-visibility/sites/:id/consensus", route(aiVisibility.getAiVisibilityConsensus));
app.get("/v1/ai-visibility/sites/:id/sentiment", route(aiVisibility.getAiVisibilitySentiment));
app.get("/v1/ai-visibility/sites/:id/cited-sources", route(aiVisibility.getAiVisibilityCitedSources));
app.post("/v1/ai-visibility/sites/:id/prompt-volumes", route(aiVisibility.getAiPromptVolumes));
app.post("/v1/ai-visibility/mentions", route(aiVisibility.lookupAiMentions));

app.post("/api/audit", route(runPrivateAudit));
app.get("/api/audit/jobs/:id", route(getAuditJob));
app.get("/api/audit/schedules", route(listAuditSchedules));
app.post("/api/audit/schedules", route(createAuditSchedule));
app.delete("/api/audit/schedules/:id", route(deleteAuditSchedule));
app.put("/api/audit/schedules/:id/clients", route(updateScheduleClients));
app.post("/api/public-check", route(runPublicCheck));
app.post("/api/tools/live", route(runLiveTool));

const requireFullReport = async (c, next) => {
  if (!teaserReportsOn(c.env)) return next();
  const access = await betaAccessStatus(c.req.raw, c.env);
  if (!access.ok) return next();
  if (await hasFullReportAccess(c.env, access, c.req.param("id") || "")) return next();
  return planRequiredResponse();
};
for (const path of [
  "/api/reports/:id/shares",
  "/api/reports/:id/share",
  "/api/reports/:id/client.pdf",
  "/api/reports/:id/collaboration",
  "/api/reports/:id/compare",
  "/api/reports/:id/bulk",
  "/api/reports/:id/comments",
  "/api/reports/:id/comments/:commentId",
  "/api/reports/:id/ignored-issues",
  "/api/reports/:id/content-policy",
  "/api/reports/:id/log-analysis",
  "/api/reports/:id/crawler-beacon",
  "/api/reports/:id/crawler-hits",
  "/api/reports/:id/agent-desk",
  "/api/reports/:id/rum-key",
  "/api/reports/:id/real-visitors",
  "/api/reports/:id/bing-ai-performance",
  "/api/reports/:id/competitor-playbook",
  "/api/reports/:id/indexing-ping",
  "/api/reports/:id/content-score",
  "/api/reports/:id/content-brief",
  "/api/reports/:id/content-briefs",
  "/api/reports/:id/content-briefs/*",
  "/api/reports/:id/content-ai-visibility",
  "/api/reports/:id/migration",
  "/api/reports/:id/migration/shopify",
  "/api/reports/:id/tracker-push",
  "/api/reports/:id/tracker-pushes",
  "/api/reports/:id/feed",
  "/api/reports/:id/deploy-hook",
  "/api/reports/:id/deploy-hook/*",
  "/api/reports/:id/link-opportunities",
  "/api/reports/:id/data-assets",
  "/api/reports/:id/outreach",
  "/api/reports/:id/outreach/*",
  "/api/reports/:id/reviews",
  "/api/reports/:id/review-requests",
  "/api/reports/:id/review-requests/*",
  "/api/reports/:id/local-baseline",
  "/api/reports/:id/amazon-search",
  "/api/reports/:id/amazon-search/*",
  "/api/reports/:id/review-drafts",
  "/api/reports/:id/review-watch",
  "/api/reports/:id/review-sources",
  "/api/reports/:id/review-sources/*",
  "/api/reports/:id/review-watch/*",
  "/api/reports/:id/reviews/*",
  "/api/reports/:id/gbp-posts",
  "/api/reports/:id/gbp-posts/*",
  "/api/reports/:id/gbp-edits",
  "/api/reports/:id/gbp-edits/*",
  "/api/reports/:id/serp-insights",
  "/api/reports/:id/rank-depth",
  "/api/reports/:id/rank-devices",
  "/api/reports/:id/rank-keywords",
  "/api/reports/:id/content-inventory",
  "/api/reports/:id/keyword-trends",
  "/api/reports/:id/research",
  "/api/reports/:id/keyword-research",
  "/api/reports/:id/keyword-gap",
  "/api/reports/:id/keyword-metrics",
  "/api/reports/:id/serp-results",
  "/api/reports/:id/competitor-ads",
  "/api/reports/:id/backlink-depth",
  "/api/reports/:id/rank-history",
  "/api/reports/:id/link-outreach/*",
  "/api/reports/:id/post-stacks",
  "/api/reports/:id/post-stacks/*",
  "/api/reports/:id/fan-out",
  "/api/reports/:id/power-links",
  "/api/reports/:id/ad-copy",
  "/api/reports/:id/ads-changes",
  "/api/reports/:id/ad-drafts",
  "/api/reports/:id/translations/:language",
  "/api/reports/:id/repair-queue",
  "/api/reports/:id/repair-actions",
  "/api/reports/:id/repair-actions/*",
  "/api/reports/:id/repair-proposals/*"
]) {
  app.use(path, requireFullReport);
}

app.delete("/api/report-shares/:id", route(shares.revokeReportShare));
app.get("/api/reports/:id/shares", route(shares.listReportShares));
app.post("/api/reports/:id/share", route(shares.createReportShare));
app.get("/api/reports/:id/client.pdf", route(shares.getPrivateReportPdf));
app.get("/api/reports/:id/comments", route(comments.listComments));
app.post("/api/reports/:id/comments", route(comments.addComment));
app.delete("/api/reports/:id/comments/:commentId", route(comments.deleteComment));
app.get("/api/reports/:id/collaboration", route(reports.getReportCollaboration));
app.get("/api/reports/:id/compare", route(reports.compareReports));
app.patch("/api/reports/:id/collaboration", route(reports.saveReportCollaboration));
app.post("/api/reports/:id/bulk", route(bulk.bulkUpdate));
app.get("/api/tours", route(tours.listTours));
app.post("/api/tours/:tour/seen", route(tours.markTourSeen));
app.post("/api/reports/:id/ignored-issues", route(reports.changeIgnoredIssue));
app.delete("/api/reports/:id/ignored-issues", route(reports.changeIgnoredIssue));
app.get("/api/reports/:id/content-policy", route(reports.contentPolicy));
app.put("/api/reports/:id/content-policy", route(reports.contentPolicy));
app.get("/api/reports/:id/repair-queue", route(repairAgent.getRepairQueue));
app.patch("/api/reports/:id/repair-queue", route(repairAgent.saveRepairQueue));
app.post("/api/reports/:id/repair-actions", route(repairAgent.createRepairAction));
app.post("/api/reports/:id/log-analysis", route(analyzeReportLogs));
app.post("/api/reports/:id/crawler-beacon", route(crawlerHits.createCrawlerBeacon));
app.get("/api/reports/:id/crawler-hits", route(crawlerHits.getCrawlerHits));
app.on(["GET", "POST", "DELETE"], "/api/reports/:id/agent-desk", route(agentDeskOwner));
app.all("/agent-desk/*", route(agentDeskPublic));
for (const path of ["/ask", "/a2a", "/.well-known/agent-card.json", "/.well-known/agent.json"]) {
  app.on(["GET", "POST", "OPTIONS"], path, route(ownAgentDesk));
}
app.get("/.well-known/api-catalog", (c) => {
  const origin = originOf(c);
  return textResponse(
    JSON.stringify({
      linkset: [
        {
          anchor: `${origin}/v1`,
          "service-desc": [{ href: `${origin}/openapi.json`, type: "application/openapi+json" }],
          "service-doc": [{ href: `${origin}/docs/api`, type: "text/html" }],
          "service-meta": [{ href: `${origin}/.well-known/mcp/server-card.json`, type: "application/json" }]
        }
      ]
    }),
    'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" }
  );
});
app.get("/.well-known/agents.json", (c) => {
  const origin = originOf(c);
  return textResponse(
    JSON.stringify({
      version: "0.1",
      site: origin,
      name: "SEO Fix Kit",
      description: "Google and AI search audits with evidence and a fix for every problem.",
      contact: "support@seofixkit.com",
      policies: { robots: `${origin}/robots.txt`, terms: `${origin}/terms`, llms: `${origin}/llms.txt` },
      agents: [
        {
          name: "SEO Fix Kit MCP server",
          description: "Run audits, read issues and fixes, and work with Search Console and Bing data.",
          protocol: "mcp",
          url: `${origin}/mcp`,
          card: `${origin}/.well-known/mcp/server-card.json`,
          authentication: "oauth2"
        },
        {
          name: "SEO Fix Kit agent desk",
          description: "Answers questions about SEO Fix Kit from its own docs and pages.",
          protocol: "a2a",
          url: `${origin}/a2a`,
          card: `${origin}/.well-known/agent-card.json`,
          authentication: "none"
        },
        {
          name: "SEO Fix Kit answers",
          description: "NLWeb-style answers from our docs, like /ask?query=pricing.",
          protocol: "nlweb",
          url: `${origin}/ask`,
          authentication: "none"
        },
        {
          name: "SEO Fix Kit API",
          description: "REST API for audits, issues and site data.",
          protocol: "openapi",
          url: `${origin}/openapi.json`,
          authentication: "bearer"
        }
      ]
    }),
    "application/json; charset=utf-8",
    { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" }
  );
});
app.post("/api/reports/:id/bing-ai-performance", route(crawlerHits.analyzeBingAiExport));
app.post("/api/crawler-hits", route(crawlerHits.ingestCrawlerHits));
app.post("/api/reports/:id/rum-key", route(realVisitors.createRumKey));
app.get("/api/reports/:id/real-visitors", route(realVisitors.getRealVisitors));
app.post("/api/rum", route(realVisitors.ingestRealVisitor));
app.options("/api/rum", realVisitors.rumPreflight);
app.get("/rum.js", realVisitors.rumScript);
app.get("/api/reports/:id/competitor-playbook", route(getCompetitorPlaybook));
app.post("/api/reports/:id/competitor-playbook", route(uploadCompetitorPlaybook));
app.post("/api/reports/:id/indexing-ping", route(pingIndexingApi));
app.get("/api/reports/:id/content-score", route(getContentScores));
app.post("/api/reports/:id/content-score", route(scoreContent));
app.post("/api/reports/:id/content-brief", route(postReportContentBrief));
app.get("/api/reports/:id/content-briefs", route(contentBriefs.listSiteBriefs));
app.post("/api/reports/:id/content-briefs", route(contentBriefs.planSiteBrief));
app.get("/api/reports/:id/content-briefs/:briefId", route(contentBriefs.getSiteBrief));
app.patch("/api/reports/:id/content-briefs/:briefId", route(contentBriefs.updateSiteBrief));
app.delete("/api/reports/:id/content-briefs/:briefId", route(contentBriefs.deleteSiteBrief));
app.put("/api/reports/:id/content-briefs/:briefId/draft", route(contentBriefs.saveSiteBriefDraft));
app.get("/api/reports/:id/content-briefs/:briefId/drafts", route(contentBriefs.getSiteBriefDrafts));
app.post("/api/reports/:id/content-briefs/:briefId/share", route(contentBriefs.shareSiteBrief));
app.delete("/api/reports/:id/content-briefs/:briefId/share", route(contentBriefs.shareSiteBrief));
app.get("/api/brief-shares/:token", route(contentBriefs.getSharedBrief));
app.put("/api/brief-shares/:token/draft", route(contentBriefs.saveSharedBriefDraft));
app.get("/api/brief-shares/:token/drafts", route(contentBriefs.getSharedBriefDrafts));
app.post("/api/brief-shares/:token/score", route(contentBriefs.scoreSharedBrief));
app.get("/api/reports/:id/content-ai-visibility", route(editorAiVisibility.getEditorAiVisibility));
app.post("/api/reports/:id/migration", route(buildSiteMigration));
app.post("/api/reports/:id/migration/shopify", route(pushShopifyRedirects));
app.get("/api/reports/:id/link-opportunities", route(linkOpportunities.getReportLinkOpportunities));
app.get("/api/reports/:id/data-assets", route(dataAssets.getReportDataAssets));
app.put("/api/reports/:id/outreach", route(linkOpportunities.saveReportOutreach));
app.post("/api/reports/:id/outreach/send", route(outreachMail.sendReportOutreach));
app.get("/api/reports/:id/outreach/messages", route(outreachMail.getReportOutreachMessages));
app.get("/api/reports/:id/reviews", route(reviewReplies.getReportReviews));
app.get("/api/reports/:id/review-requests", route(reviewRequests.getReportReviewRequests));
app.get("/api/reports/:id/local-baseline", route(localBaseline.get));
app.post("/api/reports/:id/local-baseline", route(localBaseline.save));
app.get("/api/reports/:id/amazon-search", route(amazonSearch.get));
app.put("/api/reports/:id/amazon-search", route(amazonSearch.save));
app.post("/api/reports/:id/amazon-search/check", route(amazonSearch.check));
app.post("/api/reports/:id/review-requests", route(reviewRequests.sendReportReviewRequests));
app.post("/api/reports/:id/review-requests/cancel", route(reviewRequests.cancelReportReviewRequests));
app.post("/api/reports/:id/review-drafts", route(reviewReplies.draftReportReviewReplies));
app.get("/api/reports/:id/review-themes", route(reviewReplies.getReportReviewThemes));
app.post("/api/reports/:id/review-themes", route(reviewReplies.runReportReviewThemes));
app.put("/api/reports/:id/reviews/:reviewId/reply", route(reviewReplies.postReportReviewReply));
app.get("/api/reports/:id/review-watch", route(reviewReplies.getReportReviewWatch));
app.get("/api/reports/:id/review-sources", route(reviewSources.getReportReviewSources));
app.put("/api/reports/:id/review-sources", route(reviewSources.putReportReviewSource));
app.post("/api/reports/:id/review-sources/reply", route(reviewSources.replyReportSourceReview));
app.delete("/api/reports/:id/review-sources/:source", route(reviewSources.deleteReportReviewSource));
app.put("/api/reports/:id/review-watch", route(reviewReplies.putReportReviewWatch));
app.delete("/api/reports/:id/review-watch/replies/:reviewId", route(reviewReplies.undoReportAutoReply));
app.get("/api/reports/:id/gbp-posts", route(gbpPosts.getReportGbpPosts));
app.post("/api/reports/:id/gbp-posts", route(gbpPosts.createReportGbpPost));
app.delete("/api/reports/:id/gbp-posts/:postId", route(gbpPosts.cancelReportGbpPost));
app.get("/api/reports/:id/gbp-edits", route(gbpEdits.getReportGbpEdits));
app.get("/api/reports/:id/gbp-edits/categories", route(gbpEdits.searchReportGbpCategories));
app.get("/api/reports/:id/gbp-edits/attributes", route(gbpEdits.getReportGbpAttributes));
app.get("/api/reports/:id/gbp-edits/links", route(gbpEdits.getReportGbpLinks));
app.post("/api/reports/:id/gbp-edits/preview", route(gbpEdits.previewReportGbpEdit));
app.post("/api/reports/:id/gbp-edits/apply", route(gbpEdits.applyReportGbpEdit));
app.post("/api/reports/:id/gbp-edits/google-updates", route(gbpEdits.resolveReportGoogleUpdate));
app.post("/api/reports/:id/gbp-edits/:editId/undo", route(gbpEdits.undoReportGbpEdit));
app.get("/api/reports/:id/serp-insights", route(serpInsights.getReportSerpInsights));
app.get("/api/reports/:id/rank-devices", route(reportRankDevices));
app.put("/api/reports/:id/rank-devices", route(reportRankDevices));
app.get("/api/reports/:id/rank-keywords", route(reportRankKeywords));
app.put("/api/reports/:id/rank-keywords", route(reportRankKeywords));
app.get("/api/reports/:id/content-inventory", route(reportContentInventory));
app.get("/api/reports/:id/keyword-trends", route(keywordTrends.getReportKeywordTrends));
app.put("/api/reports/:id/serp-insights", route(serpInsights.saveReportSerpSettings));
app.get("/api/reports/:id/rank-depth", route(rankDepth.getReportRankDepth));
app.put("/api/reports/:id/rank-depth", route(rankDepth.saveReportRankDepth));
app.get("/api/reports/:id/research", route(research.getResearchStatus));
app.post("/api/reports/:id/keyword-research", route(research.postKeywordResearch));
app.post("/api/reports/:id/keyword-gap", route(research.postKeywordGap));
app.post("/api/reports/:id/keyword-metrics", route(research.postKeywordMetrics));
app.post("/api/reports/:id/serp-results", route(research.postSerpResults));
app.post("/api/reports/:id/competitor-ads", route(research.postCompetitorAds));
app.post("/api/reports/:id/backlink-depth", route(research.postBacklinkDepth));
app.post("/api/reports/:id/rank-history", route(postReportRankImport));
app.get("/api/reports/:id/link-outreach/:action", route(linkOpportunities.reportLinkOutreach));
app.post("/api/reports/:id/link-outreach/:action", route(linkOpportunities.reportLinkOutreach));
app.get("/api/reports/:id/post-stacks", route(reportPostStacks));
app.post("/api/reports/:id/post-stacks", route(reportPostStacks));
app.post("/api/reports/:id/post-stacks/check", route(reportPostStacks));
app.put("/api/reports/:id/post-stacks/:stackId", route(reportPostStacks));
app.post("/api/reports/:id/post-stacks/:stackId/index", route(reportPostStacks));
app.post("/api/reports/:id/post-stacks/:stackId/publish", route(reportPostStacks));
app.get("/api/post-publish", route(postPublishAccounts));
app.put("/api/post-publish/:channel", route(postPublishAccounts));
app.delete("/api/post-publish/:channel", route(postPublishAccounts));
app.post("/api/post-publish/linkedin/connect", route(postPublishAccounts));
app.get("/api/post-publish/linkedin/callback", route(finishLinkedinPublishConnect));
app.get("/api/reports/:id/fan-out", route(getReportFanOut));
app.get("/api/reports/:id/translations/:language", route(getReportTranslation));
app.get("/api/ui-translations", route(listUiLanguages));
app.get("/api/ui-translations/:language", route(getUiTranslation));
app.post(
  "/api/reports/:id/translations/:language",
  route((request, env) => runReportTranslation(request, env))
);
app.post("/api/reports/:id/ad-copy", route(runReportAdCopy));
app.post("/api/reports/:id/ads-changes", route(runReportAdsChanges));
app.post("/api/reports/:id/ad-drafts", route(runReportAdDraft));
app.post(
  "/api/reports/:id/fan-out",
  route((request, env) => runReportFanOut(request, env))
);
app.get(
  "/api/reports/:id/repair-actions/:actionId/implementation.md",
  route(repairAgent.getRepairActionImplementationPack)
);
app.get("/api/reports/:id/repair-actions/:actionId/proof.md", route(repairAgent.getRepairActionProofReceipt));
app.patch("/api/reports/:id/repair-actions/:actionId", route(repairAgent.updateRepairAction));
app.patch("/api/reports/:id/repair-proposals/:proposalId", route(reports.updateRepairProposalApproval));
app.get("/api/reports/:id/brief.md", route(reports.getSavedReport));
app.get("/api/reports/:id/remediation-brief.json", route(reports.getSavedReport));
app.get("/api/reports/:id/issues.xlsx", route(reports.getSavedReport));
app.get("/api/reports/:id", route(reports.getSavedReport));

app.post("/api/large-crawls", route(createLargeRenderedCrawl));
app.get("/api/large-crawls", route(listLargeRenderedCrawls));
app.get("/api/large-crawls/:id", route(getLargeRenderedCrawl));
app.get("/api/large-crawls/:id/issues/:file", route(largeCrawlIssueCsv));
app.post("/api/large-crawls/:id/retry", route(retryLargeRenderedCrawl));
app.post("/api/large-crawls/:id/batches/claim", route(claimLargeRenderedCrawlBatch));
app.post("/api/large-crawls/:id/batches/process", route(processLargeRenderedCrawlBatch));
app.post("/api/large-crawls/:id/batches/:batchId/proof", route(saveLargeRenderedCrawlBatchProof));
app.post("/api/large-crawls/:id/merge", route(markLargeRenderedCrawlReadyToMerge));

app.all("/mcp", route(mcpEndpoint));
app.get("/.well-known/mcp/server-card.json", route(mcpServerCard));
for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
  app.get(path, route(mcpOAuth.protectedResourceMetadata));
}
app.get("/.well-known/oauth-authorization-server", route(mcpOAuth.authorizationServerMetadata));
app.get("/.well-known/openai-apps-challenge", route(mcpOAuth.openAiAppsChallenge));
for (const path of [
  "/.well-known/oauth-protected-resource",
  "/.well-known/oauth-authorization-server",
  "/oauth/register",
  "/oauth/token"
]) {
  app.options(path, mcpOAuth.oauthPreflight);
}
app.post("/oauth/register", route(mcpOAuth.registerClient));
app.post("/oauth/token", route(mcpOAuth.exchangeToken));
app.get("/oauth/authorize", route(mcpOAuth.authorizePage));
app.post("/oauth/authorize", route(mcpOAuth.approveAuthorize));
app.get("/oauth/authorize/resume", route(mcpOAuth.resumeAuthorize));
app.get("/oauth/authorize/pending", route(mcpOAuth.pendingAuthorize));
app.post("/oauth/authorize/switch-account", route(mcpOAuth.switchAuthorizeAccount));
app.get("/v1/search-console/properties", route(searchConsoleApi.apiGscProperties));
app.get("/v1/search-console/sitemaps", route(searchConsoleApi.apiGscSitemaps));
app.get("/v1/search-console/opportunities", route(searchConsoleApi.apiGscOpportunities));
app.get("/v1/search-console/intent", route(searchConsoleApi.apiGscIntent));
app.post("/v1/search-console/query", route(searchConsoleApi.apiGscQuery));
app.post("/v1/search-console/inspect", route(searchConsoleApi.apiGscInspect));
app.post("/v1/search-console/sitemaps", route(searchConsoleApi.apiGscSubmitSitemap));
app.get("/v1/bing/sites", route(bingApi.apiBingSites));
app.get("/v1/bing/queries", route(bingApi.apiBingQueries));
app.get("/v1/bing/pages", route(bingApi.apiBingPages));
app.get("/v1/bing/traffic", route(bingApi.apiBingTraffic));
app.get("/v1/bing/crawl-issues", route(bingApi.apiBingCrawlIssues));
app.post("/v1/bing/url-info", route(bingApi.apiBingUrlInfo));
app.post("/v1/bing/submit-urls", route(bingApi.apiBingSubmitUrls));
app.get("/v1/bing/sitemaps", route(bingApi.apiBingSitemaps));
app.post("/v1/bing/sitemaps", route(bingApi.apiBingSubmitSitemap));
app.post("/v1/bing/ai-citations", route(bingApi.apiBingAiCitations));
app.post("/v1/page-check", route(developerApi.apiPageCheck));
app.get("/v1/content-ai-visibility", route(editorAiVisibility.apiGetEditorAiVisibility));
app.get("/v1/content-briefs", route(apiListContentBriefs));
app.post("/v1/content-briefs", route(apiCreateContentBrief));
app.get("/v1/content-briefs/:id", route(apiGetContentBrief));
app.patch("/v1/content-briefs/:id", route(apiCustomiseContentBrief));
app.post("/v1/content-briefs/:id/score", route(apiScoreContentDraft));
app.post("/v1/content-briefs/:id/draft", route(apiSaveContentDraft));
app.get("/v1/content-briefs/:id/drafts", route(apiContentDraftHistory));
app.post("/v1/draft-check", route(apiDraftCheck));
app.get("/v1/usage", route(developerApi.apiGetUsage));
app.get("/v1/link-alerts", route(emailPreferences.apiGetLinkAlerts));
app.patch("/v1/link-alerts", route(emailPreferences.apiUpdateLinkAlerts));
app.get("/v1/projects", route(developerApi.apiListProjects));
app.get("/v1/links", route(developerApi.apiLinkProfile));
app.get("/v1/sites/:host/notes", route(siteNotes.apiGetSiteNotes));
app.get("/v1/sites/:host/ai-fix-verdicts", route(aiFixVerdict.apiGetAiFixVerdicts));
app.get("/v1/sites/:host/ai-search-performance", route(aiSearchPerformance.apiGetAiSearchPerformance));
app.post("/v1/sites/:host/ai-search-performance", route(aiSearchPerformance.apiPostAiSearchPerformance));
app.delete("/v1/sites/:host/ai-search-performance", route(aiSearchPerformance.apiDeleteAiSearchPerformance));
app.get("/v1/sites/:host/ai-crawlers", route(aiTrafficApi.apiGetAiCrawlers));
app.get("/v1/sites/:host/agent-desk", route(apiGetAgentDesk));
app.get("/v1/sites/:host/ai-referrals", route(aiTrafficApi.apiGetAiReferrals));
app.get("/v1/sites/:host/clarity", route(clarity.apiGetClarity));
app.post("/v1/sites/:host/notes", route(siteNotes.apiPostSiteNote));
app.delete("/v1/sites/:host/notes/:id", route(siteNotes.apiRemoveSiteNote));
app.get("/v1/sites/:host/segments", route(siteSegments.apiGetSiteSegments));
app.put("/v1/sites/:host/segments", route(siteSegments.apiPutSiteSegments));
app.get("/v1/sites/:host/profile", route(siteProfile.apiGetSiteProfile));
app.put("/v1/sites/:host/profile", route(siteProfile.apiPutSiteProfile));
app.get("/v1/sites/:host/settings", route(siteSettings.apiGetSiteSettings));
app.patch("/v1/sites/:host/settings", route(siteSettings.apiUpdateSiteSettings));
app.post("/v1/projects", route(developerApi.apiCreateProject));
app.post("/v1/projects/bulk", route(developerApi.apiCreateProjectsBulk));
app.post("/v1/projects/:id/verify", route(access.apiVerifySite));
app.delete("/v1/projects/:id", route(access.apiRemoveSite));
app.get("/v1/audits", route(developerApi.apiListAudits));
app.get("/v1/looker/audits", route(developerApi.apiLookerAudits));
app.get("/v1/looker/ai-visibility", route(developerApi.apiLookerAiVisibility));
app.get("/v1/looker/ai-traffic", route(developerApi.apiLookerAiTraffic));
app.get("/v1/looker/rankings", route(developerApi.apiLookerRankings));
app.get("/v1/looker/local", route(developerApi.apiLookerLocal));
app.get("/v1/looker/business-profile", route(developerApi.apiLookerBusinessProfile));
app.get("/v1/looker/review-themes", route(developerApi.apiLookerReviewThemes));
app.post("/v1/webhooks", route(developerApi.apiCreateWebhook));
app.patch("/v1/webhooks/:id", route(developerApi.apiUpdateWebhook));
app.delete("/v1/webhooks/:id", route(developerApi.apiRevokeWebhook));
app.post("/v1/audits", route(developerApi.apiCreateAudit));
app.get("/v1/audits/:id", route(developerApi.apiGetAudit));
app.delete("/v1/audits/:id", route(developerApi.apiDeleteAudit));
app.get("/v1/audits/:id/issues", route(developerApi.apiGetAuditIssues));
app.get("/v1/audits/:id/report", route(developerApi.apiGetAuditReport));
app.get("/v1/audits/:id/compare", route(developerApi.apiCompareAudits));
app.get("/v1/audits/:id/paid-ads", route(developerApi.apiGetPaidAds));
app.post("/v1/audits/:id/ad-copy", route(developerApi.apiWriteAdCopy));
app.post("/v1/audits/:id/ask", route(developerApi.apiAskAudit));
app.post("/v1/audits/:id/ads-changes", route(developerApi.apiApplyAdsChanges));
app.post("/v1/audits/:id/ad-drafts", route(developerApi.apiPublishAdDraft));
app.get("/v1/audits/:id/repair-queue", route(developerApi.apiGetRepairQueue));
app.get("/v1/audits/:id/link-opportunities", route(linkOpportunities.apiGetLinkOpportunities));
app.get("/v1/audits/:id/data-assets", route(dataAssets.apiGetDataAssets));
app.put("/v1/audits/:id/outreach", route(linkOpportunities.apiSaveOutreach));
app.get("/v1/outreach/do-not-contact", route(doNotContact.apiGetDoNotContact));
app.get("/v1/outreach/do-not-contact/check", route(doNotContact.apiCheckDoNotContact));
app.post("/v1/outreach/do-not-contact", route(doNotContact.apiAddToDoNotContact));
app.delete("/v1/outreach/do-not-contact/:entry", route(doNotContact.apiRemoveFromDoNotContact));
app.get("/v1/audits/:id/post-stacks", route(apiPostStacks));
app.post("/v1/audits/:id/post-stacks", route(apiPostStacks));
app.post("/v1/audits/:id/post-stacks/check", route(apiPostStacks));
app.put("/v1/audits/:id/post-stacks/:stack_id", route(apiPostStacks));
app.post("/v1/audits/:id/post-stacks/:stack_id/index", route(apiPostStacks));
app.post("/v1/audits/:id/post-stacks/:stack_id/publish", route(apiPostStacks));
app.get("/v1/audits/:id/serp-insights", route(serpInsights.apiGetSerpInsights));
app.get("/v1/audits/:id/rank-devices", route(apiRankDevices));
app.put("/v1/audits/:id/rank-devices", route(apiRankDevices));
app.get("/v1/audits/:id/rank-keywords", route(apiRankKeywords));
app.put("/v1/audits/:id/rank-keywords", route(apiRankKeywords));
app.get("/v1/audits/:id/content-inventory", route(apiContentInventory));
app.get("/v1/audits/:id/keyword-trends", route(keywordTrends.apiGetKeywordTrends));
app.put("/v1/audits/:id/serp-insights", route(serpInsights.apiSaveSerpSettings));
app.get("/v1/audits/:id/tag-rules", route(serpInsights.apiGetTagRules));
app.get("/v1/audits/:id/rank-depth", route(rankDepth.apiGetRankDepth));
app.put("/v1/audits/:id/rank-depth", route(rankDepth.apiSaveRankDepth));
app.post("/v1/audits/:id/keyword-research", route(research.apiKeywordResearch));
app.post("/v1/audits/:id/backlink-depth", route(research.apiBacklinkDepth));
app.post("/v1/audits/:id/keyword-gap", route(research.apiKeywordGap));
app.post("/v1/audits/:id/competitors", route(research.apiFindCompetitors));
app.post("/v1/audits/:id/keyword-metrics", route(research.apiKeywordMetrics));
app.post("/v1/audits/:id/serp-results", route(research.apiSerpResults));
app.post("/v1/audits/:id/competitor-ads", route(research.apiCompetitorAds));
app.get("/v1/audits/:id/competitor-playbook", route(apiGetCompetitorPlaybook));
app.post("/v1/audits/:id/competitor-playbook", route(apiUploadCompetitorPlaybook));
app.post("/v1/audits/:id/rank-history", route(apiRankImport));
app.patch("/v1/audits/:id/repair-queue", route(developerApi.apiSaveRepairQueue));
app.post("/v1/audits/:id/repair-actions", route(developerApi.apiCreateRepairAction));
app.get(
  "/v1/audits/:id/repair-actions/:actionId/implementation.md",
  route(developerApi.apiGetRepairActionImplementationPack)
);
app.get("/v1/audits/:id/repair-actions/:actionId/proof.md", route(developerApi.apiGetRepairActionProofReceipt));
app.patch("/v1/audits/:id/repair-actions/:actionId", route(developerApi.apiUpdateRepairAction));
app.get("/v1/large-crawls", route(apiListLargeRenderedCrawls));
app.post("/v1/large-crawls", route(apiCreateLargeRenderedCrawl));
app.get("/v1/large-crawls/:id", route(apiGetLargeRenderedCrawl));
app.get("/v1/large-crawls/:id/issues/:file", route(apiLargeCrawlIssueCsv));
app.post("/v1/large-crawls/:id/retry", route(apiRetryLargeRenderedCrawl));
app.post("/v1/large-crawls/:id/batches/claim", route(apiClaimLargeRenderedCrawlBatch));
app.post("/v1/large-crawls/:id/batches/process", route(apiProcessLargeRenderedCrawlBatch));
app.post("/v1/large-crawls/:id/batches/:batchId/proof", route(apiSaveLargeRenderedCrawlBatchProof));
app.post("/v1/large-crawls/:id/merge", route(apiMarkLargeRenderedCrawlReadyToMerge));

app.post("/admin/session", route(createAdminSession));
app.delete("/admin/session", route(revokeAdminSession));
app.post("/admin/beta-session", route(admin.createAdminBetaSession));
app.get("/admin/summary", route(admin.getAdminSummary));
app.get("/admin/funnel", route(admin.getFunnelSummary));
app.get("/admin/metrics/revenue", route(getRevenueMetrics));
app.get("/admin/leads.csv", route(admin.exportLeadsCsv));
app.post("/admin/invites", route(admin.createInvite));
app.post("/admin/ops/test-alert", route(admin.sendAdminTestAlert));
app.post(
  "/admin/ai-visibility/compare-models",
  route((request, env) => compareModelsAdmin(request, env))
);
app.post("/admin/reviewer-access", route(grantReviewerAccess));
app.delete("/admin/reviewer-access", route(revokeReviewerAccess));
app.patch("/admin/fix-requests/:id", route(admin.updateFixRequestAdmin));
app.post("/admin/account-deletions", route(admin.deleteAccountAdmin));
app.get("/admin/data-requests", route(admin.exportSubjectAdmin));
app.post("/admin/data-requests/erase", route(admin.eraseSubjectAdmin));
app.get("/admin/feedback", route(feedback.listFeedback));

app.get("/.well-known/seofixkit-report-domain.txt", route(shares.getReportDomainChallenge));
app.post("/r/:id/unlock", route(shares.unlockClientReport));
app.get("/r/:file{.+\\.pdf}", route(shares.getClientReportPdf));
app.get("/r/:id", route(shares.getClientReport));

const badgeRoute = (handler) => (c) => handler(c.req.raw, c.env, c.req.param(), originOf(c), executionContext(c));
app.get("/api/reports/:id/badge", badgeRoute(badges.getScoreBadgeForReport));
app.get("/api/reports/:id/fix-kit", badgeRoute(getFixKit));
app.get("/api/reports/:id/fix-kit.zip", badgeRoute(downloadFixKit));
app.get("/api/reports/:id/github-pr", badgeRoute(github.listFixPullRequests));
app.post("/api/reports/:id/github-pr", badgeRoute(github.createFixPullRequest));
app.get("/api/github", route(github.getGitHubConnection));
app.post("/api/github/connect", route(github.startGitHubConnect));
app.get("/api/github/callback", route(github.finishGitHubConnect));
app.delete("/api/github", route(github.disconnectGitHub));
app.post("/api/reports/:id/badge", badgeRoute(badges.createScoreBadge));
app.delete("/api/badges/:id", badgeRoute(badges.revokeScoreBadge));
const paramRoute = (handler) => (c) => handler(c.req.raw, c.env, c.req.param(), executionContext(c));
for (const path of ["/api/extension/page", "/api/extension/fixes/:id", "/api/extension/recheck"]) {
  app.options(path, extensionApi.extensionPreflight);
}
app.get("/api/extension/page", route(extensionApi.getExtensionPage));
app.post("/api/extension/fixes/:id", paramRoute(extensionApi.reviewExtensionFix));
app.post("/api/extension/recheck", route(extensionApi.recheckExtensionPage));
app.post("/admin/feedback/:token/approve", paramRoute(feedback.approveFeedback));
app.get("/admin/support", route(support.listSupportTickets));
app.patch("/admin/support/:id", paramRoute(support.updateSupportTicket));
app.get("/admin/roadmap", route(roadmap.listRoadmapAdmin));
app.post("/admin/roadmap", route(roadmap.createRoadmapItem));
app.patch("/admin/roadmap/:id", paramRoute(roadmap.updateRoadmapItem));
app.delete("/admin/roadmap/:id", paramRoute(roadmap.deleteRoadmapItem));
app.get("/roadmap", (c) => {
  const look = { newLook: c.get("look") === "new" };
  if (look.newLook) c.set("lookFinal", true);
  return roadmap.showRoadmap(c.req.raw, c.env, look);
});
app.post("/roadmap/:id/vote", paramRoute(roadmap.voteRoadmap));
app.get("/api/sso/:provider/start", paramRoute(sso.startSso));
app.get("/api/sso/:provider/callback", paramRoute(sso.finishSso));
app.get("/admin/discount-requests", route(packaging.listDiscountRequests));
app.get("/admin/shopify-purchases", route(shopifyRefunds.listShopifyPurchases));
app.get("/admin/email-health", route(emailHealthRoutes.getEmailHealth));
app.post("/admin/email-suppressions", route(emailHealthRoutes.changeEmailSuppression));
app.post("/admin/shopify-refunds", route(shopifyRefunds.recordShopifyRefund));
app.post("/admin/discount-requests/:id/approve", paramRoute(packaging.approveDiscountRequest));
app.post("/admin/discount-requests/:id/decline", paramRoute(packaging.declineDiscountRequest));
app.get("/api/fix-connections", route(cmsFixes.listFixConnections));
app.delete("/api/fix-connections/:id", paramRoute(cmsFixes.deleteFixConnection));
app.get("/api/fix-connections/:id/uninstall-check", paramRoute(cmsFixes.getUninstallCheck));
app.post("/api/fix-connections/:id/revert-all", paramRoute(cmsFixes.revertAllFixes));
app.post("/api/fix-connections/wordpress/start", route(cmsFixes.startWordPressConnection));
app.get("/api/fix-connections/wordpress/callback", route(cmsFixes.finishWordPressConnection));
app.post("/api/fix-connections/shopify/start", route(cmsFixes.startShopifyConnection));
app.get("/api/fix-connections/shopify/callback", route(cmsFixes.finishShopifyConnection));
app.post("/api/fix-connections/webflow/start", route(cmsFixes.startWebflowConnection));
app.get("/api/fix-connections/webflow/callback", route(cmsFixes.finishWebflowConnection));
app.post("/api/fix-connections/hubspot/start", route(cmsConnectMore.startHubSpotConnection));
app.get("/api/fix-connections/hubspot/callback", route(cmsConnectMore.finishHubSpotConnection));
app.post("/api/fix-connections/wix/start", route(cmsConnectMore.startWixConnection));
app.get("/api/fix-connections/wix/callback", route(cmsConnectMore.finishWixConnection));
app.post("/api/fix-connections/:provider/token", paramRoute(cmsConnectMore.connectWithToken));
app.post("/api/webhooks/shopify", route(cmsFixes.shopifyWebhook));
app.get("/shopify", route(launchShopifyApp));
app.get("/api/shopify/callback", route(finishShopifyInstall));
app.get("/api/shopify/billing/return", route(finishShopifyCharge));
app.get("/downloads/seo-fix-kit-connector.zip", route(cmsFixes.downloadWordPressPlugin));
app.get("/downloads/seo-fix-kit-connector.json", route(cmsFixes.wordPressPluginUpdateInfo));
app.get("/api/reports/:id/cms-fixes", paramRoute(cmsFixes.getCmsFixes));
app.on(["GET", "PUT"], "/api/reports/:id/autopilot", paramRoute(autopilotSettings));
app.get("/api/reports/:id/wordpress-site", paramRoute(wordpressSite.getWordPressSite));
app.post("/api/reports/:id/wordpress-site/redirects", paramRoute(wordpressSite.saveWordPressRedirects));
app.post("/api/reports/:id/wordpress-site/schema", paramRoute(wordpressSite.saveWordPressSiteSchema));
app.post("/api/reports/:id/wordpress-site/settings", paramRoute(wordpressSite.saveWordPressSettings));
app.get("/api/wordpress/dashboard", (c) => wordpressSite.getWordPressDashboard(c.req.raw, c.env));
app.get("/api/reports/:id/ai-fixes", paramRoute(aiFixes.getAiFixes));
app.post("/api/reports/:id/ai-fixes/generate", paramRoute(aiFixes.generateAiFixes));
app.post("/api/reports/:id/ai-fixes/review", paramRoute(aiFixes.reviewAiFixes));
app.post("/api/reports/:id/ai-fixes/schema-from-url", paramRoute(aiFixes.startSchemaFromUrl));
app.get("/api/reports/:id/golden-pages", paramRoute(aiFixes.getGoldenPages));
app.get("/api/reports/:id/meta-templates", paramRoute(metaTemplates.getMetaTemplates));
app.post("/api/reports/:id/meta-templates", paramRoute(metaTemplates.saveMetaTemplates));
app.get("/api/reports/:id/proof", paramRoute(proof.getProof));
app.put("/api/reports/:id/goals", paramRoute(proof.saveGoal));
app.post("/api/reports/:id/split-tests", paramRoute(proof.startSplitTest));
app.post("/api/reports/:id/split-tests/:testId/end", paramRoute(proof.endSplitTest));
app.post("/api/reports/:id/assistant", paramRoute(aiFixes.askReportAssistant));
app.get("/api/analytics-sources", route(analyticsSources.listSources));
app.put("/api/analytics-sources", route(analyticsSources.saveSource));
app.delete("/api/analytics-sources/:host", paramRoute(analyticsSources.deleteSource));
app.get("/api/gohighlevel", route(highLevel.getHighLevel));
app.post("/api/gohighlevel/connect", route(highLevel.startHighLevelConnect));
app.get("/api/gohighlevel/callback", route(highLevel.finishHighLevelConnect));
app.get("/api/gohighlevel/locations/:locationId/pipelines", paramRoute(highLevel.listHighLevelPipelines));
app.put("/api/gohighlevel/locations/:locationId", paramRoute(highLevel.saveHighLevelLocation));
app.post("/api/gohighlevel/locations/:locationId/summary", paramRoute(highLevel.pushHighLevelSummary));
app.delete("/api/gohighlevel/locations/:locationId", paramRoute(highLevel.deleteHighLevelLocation));
app.post("/api/webhooks/gohighlevel", route(highLevel.highLevelWebhook));
app.get("/api/trackers", route(integrations.listTrackers));
app.post("/api/trackers", route(integrations.saveTracker));
app.delete("/api/trackers/:provider", paramRoute(integrations.deleteTracker));
app.get("/api/reports/:id/tracker-pushes", paramRoute(integrations.listTrackerPushes));
app.post("/api/reports/:id/tracker-push", paramRoute(integrations.pushToTracker));
app.post("/api/reports/:id/feed", paramRoute(integrations.createReportFeed));
app.delete("/api/reports/:id/feed", paramRoute(integrations.revokeReportFeed));
app.get("/api/feeds/:token/:view", paramRoute(integrations.serveReportFeed));
app.get("/api/callrail", route(callrail.getCallRail));
app.post("/api/callrail/check", route(callrail.checkCallRail));
app.post("/api/callrail", route(callrail.saveCallRail));
app.post("/api/callrail/sync", route(callrail.syncCallRailNow));
app.delete("/api/callrail", route(callrail.deleteCallRail));
app.get("/api/reports/:id/callrail", paramRoute(callrail.reportCallRail));
app.get("/api/reports/:id/clarity", paramRoute(clarity.getReportClarity));
app.post("/api/reports/:id/clarity", paramRoute(clarity.connectReportClarity));
app.post("/api/reports/:id/clarity/sync", paramRoute(clarity.syncReportClarity));
app.delete("/api/reports/:id/clarity", paramRoute(clarity.deleteReportClarity));
app.get("/api/bigquery", route(bigquery.getBigQueryExport));
app.post("/api/bigquery", route(bigquery.saveBigQueryExport));
app.delete("/api/bigquery", route(bigquery.deleteBigQueryExport));
app.post("/api/bigquery/export", route(bigquery.exportBigQueryNow));
app.get("/api/reports/:id/gitlab-mr", paramRoute(gitlab.listGitLabMergeRequests));
app.post("/api/reports/:id/gitlab-mr", paramRoute(gitlab.createGitLabMergeRequest));
app.get("/api/channels", route(channels.getChannels));
app.post("/api/channels/:provider/connect", paramRoute(channels.startChannelConnect));
app.delete("/api/channels/:provider", paramRoute(channels.disconnectChannel));
app.get("/api/connect/:provider/callback", paramRoute(channels.finishChannelConnect));
app.get("/api/channels/etsy/audit", paramRoute(channels.getEtsyAudit));
app.get("/api/channels/amazon/audit", paramRoute(channels.getAmazonAudit));
app.get("/api/reports/:id/channels/pinterest", paramRoute(channels.getPinterestPages));
app.get("/api/reports/:id/channels/youtube", paramRoute(channels.getYouTubeChannel));
app.get("/api/reports/:id/deploy-hook", paramRoute(deployHooks.getDeployHook));
app.post("/api/reports/:id/deploy-hook", paramRoute(deployHooks.createDeployHook));
app.put("/api/reports/:id/deploy-hook/secret", paramRoute(deployHooks.saveDeploySecret));
app.delete("/api/reports/:id/deploy-hook", paramRoute(deployHooks.deleteDeployHook));
app.post("/api/hooks/deploy/:token", paramRoute(deployHooks.receiveDeployHook));
app.post("/api/reports/:id/cms-fixes/preview", paramRoute(cmsFixes.previewCmsFixes));
app.post("/api/reports/:id/cms-fixes/apply", paramRoute(cmsFixes.applyCmsFixes));
app.post("/api/reports/:id/cms-fixes/:applicationId/rollback", paramRoute(cmsFixes.rollbackCmsFix));
app.post("/api/reports/:id/cms-fixes/:applicationId/verify", paramRoute(cmsFixes.verifyCmsFix));
app.get("/v1/audits/:id/cms-fixes", paramRoute(cmsFixes.getCmsFixes));
app.post("/v1/audits/:id/cms-fixes/preview", paramRoute(cmsFixes.previewCmsFixes));
app.post("/v1/audits/:id/cms-fixes/apply", paramRoute(cmsFixes.applyCmsFixes));
app.get("/api/reports/:id/power-links", paramRoute(getPowerLinks));
app.get("/v1/audits/:id/power-links", paramRoute(getPowerLinks));
app.get("/v1/redirects/trace", route(redirectRoutes.apiTraceRedirect));
app.get("/v1/audits/:id/redirects", paramRoute(redirectRoutes.apiListRedirects));
app.post("/v1/audits/:id/redirects/preview", paramRoute(redirectRoutes.apiPreviewRedirect));
app.post("/v1/audits/:id/redirects", paramRoute(redirectRoutes.apiSetRedirect));
app.post("/v1/audits/:id/cms-fixes/:applicationId/rollback", paramRoute(cmsFixes.rollbackCmsFix));
app.post("/v1/audits/:id/cms-fixes/:applicationId/verify", paramRoute(cmsFixes.verifyCmsFix));
app.get("/v1/audits/:id/reviews", route(reviewReplies.getReportReviews));
app.post("/v1/audits/:id/review-drafts", route(reviewReplies.draftReportReviewReplies));
app.get("/v1/audits/:id/review-themes", route(reviewReplies.getReportReviewThemes));
app.post("/v1/audits/:id/review-themes", route(reviewReplies.runReportReviewThemes));
app.put("/v1/audits/:id/reviews/:reviewId/reply", route(reviewReplies.postReportReviewReply));
app.get("/v1/audits/:id/review-watch", route(reviewReplies.getReportReviewWatch));
app.put("/v1/audits/:id/review-watch", route(reviewReplies.putReportReviewWatch));
app.delete("/v1/audits/:id/review-watch/replies/:reviewId", route(reviewReplies.undoReportAutoReply));
app.get("/v1/audits/:id/gbp-posts", route(gbpPosts.getReportGbpPosts));
app.post("/v1/audits/:id/gbp-posts", route(gbpPosts.createReportGbpPost));
app.delete("/v1/audits/:id/gbp-posts/:postId", route(gbpPosts.cancelReportGbpPost));
app.get("/v1/audits/:id/review-requests", route(reviewRequests.getReportReviewRequests));
app.get("/v1/audits/:id/local-baseline", route(localBaseline.get));
app.post("/v1/audits/:id/local-baseline", route(localBaseline.save));
app.get("/v1/audits/:id/amazon-search", route(amazonSearch.get));
app.put("/v1/audits/:id/amazon-search", route(amazonSearch.save));
app.post("/v1/audits/:id/amazon-search/check", route(amazonSearch.check));
app.post("/v1/audits/:id/review-requests", route(reviewRequests.sendReportReviewRequests));
app.post("/v1/audits/:id/review-requests/cancel", route(reviewRequests.cancelReportReviewRequests));
app.get("/v1/audits/:id/review-sources", route(reviewSources.getReportReviewSources));
app.put("/v1/audits/:id/review-sources", route(reviewSources.putReportReviewSource));
app.post("/v1/audits/:id/review-sources/reply", route(reviewSources.replyReportSourceReview));
app.delete("/v1/audits/:id/review-sources/:source", route(reviewSources.deleteReportReviewSource));
app.get("/v1/audits/:id/gbp-edits", route(gbpEdits.getReportGbpEdits));
app.post("/v1/audits/:id/gbp-edits/preview", route(gbpEdits.previewReportGbpEdit));
app.post("/v1/audits/:id/gbp-edits/apply", route(gbpEdits.applyReportGbpEdit));
app.post("/v1/audits/:id/gbp-edits/:editId/undo", route(gbpEdits.undoReportGbpEdit));
app.get("/v1/audits/:id/gbp-performance", route(localReport.getGbpPerformance));
app.get("/v1/audits/:id/local-grid", route(localReport.getLocalGrid));
app.get("/badge/:file{[a-f0-9]+\\.svg}", badgeRoute(badges.serveBadgeSvg));
app.get("/score/:id/card.png", badgeRoute(badges.serveScoreCard));
app.get("/og/card.png", async (c) => (await import("./routes/og-cards.js")).serveOgCard(c.req.raw, c.env, originOf(c)));
app.get("/score/:id", badgeRoute(badges.showScorePage));
app.get("/api/widget", badgeRoute(auditWidget.getAuditWidget));
app.post("/api/widget", badgeRoute(auditWidget.createAuditWidget));
app.delete("/api/widget", badgeRoute(auditWidget.revokeAuditWidget));
app.get("/embed/:id", badgeRoute(auditWidget.showWidgetPage));
app.post("/api/embed/:id/check", badgeRoute(auditWidget.runWidgetCheck));
app.get("/v1/agency/clients", badgeRoute(agencyApi.apiListClients));
app.patch("/v1/agency/clients/:host", badgeRoute(agencyApi.apiUpdateClient));
app.get("/v1/agency/clients/:host/log", badgeRoute(agencyApi.apiGetClientLog));
app.post("/v1/agency/clients/:host/log", badgeRoute(agencyApi.apiAddClientLog));
app.put("/v1/agency/clients/:host/report", badgeRoute(agencyApi.apiSetClientReport));
app.get("/v1/agency/clients/:host/portal-users", badgeRoute(agencyApi.apiListPortalUsers));
app.post("/v1/agency/clients/:host/portal-users", badgeRoute(agencyApi.apiAddPortalUser));
app.delete("/v1/agency/clients/:host/portal-users", badgeRoute(agencyApi.apiRemovePortalUser));
app.post("/v1/agency/intake-links", badgeRoute(agencyApi.apiCreateIntakeLink));
app.delete("/v1/agency/proposals/:id", badgeRoute(agencyApi.apiRevokeProposal));
app.delete("/v1/audits/:id/shares/:share_id", badgeRoute(agencyApi.apiRevokeShare));
app.get("/v1/agency/prospects", badgeRoute(agencyApi.apiListProspects));
app.post("/v1/agency/prospects", badgeRoute(agencyApi.apiStartProspects));
app.post("/v1/agency/leads", badgeRoute(agencyApi.apiFindLeads));
app.get("/v1/social-leads", route(socialLeads));
app.post("/v1/social-leads", route(socialLeads));
app.put("/v1/social-leads/settings", route(socialLeads));
app.post("/v1/social-leads/scan", route(socialLeads));
app.patch("/v1/social-leads/:id", route(socialLeads));
app.get("/api/social-leads", route(socialLeads));
app.post("/api/social-leads", route(socialLeads));
app.put("/api/social-leads/settings", route(socialLeads));
app.post("/api/social-leads/scan", route(socialLeads));
app.patch("/api/social-leads/:id", route(socialLeads));
app.get("/v1/agency/proposals", badgeRoute(agencyApi.apiListProposals));
app.post("/v1/audits/:id/proposals", badgeRoute(agencyApi.apiCreateProposal));
app.get("/v1/audits/:id/shares", badgeRoute(agencyApi.apiListShares));
app.post("/v1/audits/:id/share", badgeRoute(agencyApi.apiCreateShare));
app.get("/v1/audits/:id/client-summary", badgeRoute(agencyApi.apiGetClientSummary));
app.post("/v1/audits/:id/client-summary", badgeRoute(agencyApi.apiDraftClientSummary));
app.put("/v1/audits/:id/client-summary", badgeRoute(agencyApi.apiEditClientSummary));
app.post("/v1/audits/:id/send-to-clients", badgeRoute(agencyApi.apiSendToClients));
app.get("/api/agency/clients", badgeRoute(agency.listAgencyClients));
app.patch("/api/agency/clients/:host", badgeRoute(agency.updateAgencyClient));
app.get("/api/agency/clients/:host/log", badgeRoute(agency.getAgencyWorkLog));
app.post("/api/agency/clients/:host/log", badgeRoute(agency.addAgencyWorkNote));
app.post("/api/agency/clients/:host/portal-users", badgeRoute(agency.addPortalUser));
app.delete("/api/agency/portal-users/:id", badgeRoute(agency.removePortalUser));
app.get("/api/agency/prospects", badgeRoute(agency.listProspects));
app.post("/api/agency/leads", badgeRoute(agencyLeads.findLeads));
app.post("/api/agency/prospects", badgeRoute(agency.startProspects));
app.get("/api/agency/proposals", badgeRoute(agency.listProposals));
app.delete("/api/agency/proposals/:id", badgeRoute(agency.revokeProposal));
app.put("/api/agency/proposals/:id/answer", badgeRoute(agency.answerProposal));
app.get("/api/agency/widget", badgeRoute(agency.getWidgetSettings));
app.put("/api/agency/widget", badgeRoute(agency.saveWidgetSettings));
app.post("/api/reports/:id/proposals", badgeRoute(agency.createProposal));
app.get("/api/reports/:id/client-summary", badgeRoute(agency.getClientSummary));
app.post("/api/reports/:id/client-summary", badgeRoute(agency.runClientSummary));
app.put("/api/reports/:id/client-summary", badgeRoute(agency.updateClientSummary));
app.post("/api/reports/:id/send-to-clients", badgeRoute(agency.sendReportToClientsNow));
app.get("/p/:id", badgeRoute(agency.showProposal));
app.all("/portal", badgeRoute(agency.clientPortal));
app.all("/portal/*", badgeRoute(agency.clientPortal));
app.put("/api/agency/clients/:host/access", badgeRoute(onboarding.setClientAccess));
app.post("/api/agency/intake-links", badgeRoute(onboarding.createIntakeLink));
app.delete("/api/agency/intake/:id", badgeRoute(onboarding.dismissIntake));
app.get("/api/agency/sender", badgeRoute(onboarding.getSenderSettings));
app.put("/api/agency/sender", badgeRoute(onboarding.saveSenderSettings));
app.post("/api/agency/sender/verify", badgeRoute(onboarding.verifySender));
app.get("/api/reports/:id/peer-benchmark", badgeRoute(onboarding.getPeerBenchmark));
app.get("/intake/:id", badgeRoute(onboarding.intakePage));
app.post("/intake/:id", badgeRoute(onboarding.intakePage));

app.get("/fixture/rendered-page", async (c) =>
  textResponse(await renderedFixture(originOf(c)), "text/html; charset=utf-8", { "x-robots-tag": "noindex, nofollow" })
);
app.get("/fixture/robots.txt", (c) =>
  textResponse(`User-agent: *\nAllow: /\n\nSitemap: ${originOf(c)}/fixture/sitemap.xml\n`, "text/plain; charset=utf-8")
);
app.get("/fixture/sitemap.xml", (c) =>
  textResponse(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${originOf(c)}/fixture/rendered-page</loc></url></urlset>`,
    "application/xml; charset=utf-8"
  )
);

app.get("/robots.txt", (c) => textResponse(ownRobotsTxt(originOf(c)), "text/plain; charset=utf-8"));
// upstream: https://www.indexnow.org/documentation — the key file is served at the spec root and at the .well-known alias.
for (const keyPath of indexNowKeyFilePaths()) {
  app.get(keyPath, () =>
    textResponse(indexNowKeyFileBody(), "text/plain; charset=utf-8", { "x-robots-tag": "noindex, nofollow" })
  );
}
app.get("/indexnow/:file", (c) => {
  const match = /^([A-Za-z0-9-]{8,128})\.txt$/.exec(c.req.param("file"));
  if (!match)
    return new Response("Not found", {
      status: 404,
      headers: secureHeaders({ "content-type": "text/plain; charset=utf-8" })
    });
  return textResponse(match[1], "text/plain; charset=utf-8", { "x-robots-tag": "noindex, nofollow" });
});
app.get("/sitemap.xml", async (c) => {
  const origin = originOf(c);
  return textResponse(
    await localizedSitemap(c.env, origin, rootSitemap(origin, siteFeatures(c.env))),
    "application/xml; charset=utf-8"
  );
});
app.get("/llms.txt", (c) => textResponse(pages.llmsText(originOf(c), c.env), "text/plain; charset=utf-8"));
app.get("/llms-full.txt", (c) => textResponse(llmsFullText(originOf(c), c.env), "text/plain; charset=utf-8"));

const previewFinalRoute = (path, render, headers) =>
  app.get(path, async (c) => {
    const look = { newLook: c.get("look") === "new" };
    const html = await render(c, look);
    if (!html) return c.notFound();
    if (look.newLook) c.set("lookFinal", true);
    return textResponse(html, "text/html; charset=utf-8", headers);
  });
previewFinalRoute("/privacy", (c, look) => pages.privacyHtml(originOf(c), look));
previewFinalRoute("/support", (c, look) => pages.supportHtml(originOf(c), c.env, look));
previewFinalRoute("/terms", (c, look) => pages.termsHtml(originOf(c), c.env, look));
previewFinalRoute("/dpa", (c, look) => pages.dpaHtml(originOf(c), look));
for (const path of ["/.well-known/security.txt", "/security.txt"]) {
  app.get(path, (c) => textResponse(pages.securityTxt(originOf(c)), "text/plain; charset=utf-8"));
}
app.get("/docs/api", async (c) =>
  textResponse((await apiReferenceRoutes()).apiReferenceHtml(originOf(c)), "text/html; charset=utf-8")
);
app.get("/openapi.json", async (c) =>
  textResponse(
    JSON.stringify((await apiReferenceRoutes()).openApiDocument(originOf(c)), null, 2),
    "application/json; charset=utf-8",
    {
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=3600"
    }
  )
);
previewFinalRoute("/docs", (c, look) => helpIndexHtml(originOf(c), c.req.query("q"), helpInstallLinks(c.env), look));
app.get("/docs/:slug", (c) => {
  const slug = c.req.param("slug");
  if (slug.endsWith(".md")) {
    const markdown = helpMarkdown(originOf(c), slug.slice(0, -3), helpInstallLinks(c.env));
    return markdown ? textResponse(markdown, "text/markdown; charset=utf-8") : c.notFound();
  }
  const newLook = c.get("look") === "new";
  const html = helpArticleHtml(originOf(c), slug, helpInstallLinks(c.env), { newLook });
  if (html && newLook) c.set("lookFinal", helpArticleLookFinal(slug));
  return html
    ? textResponse(html, "text/html; charset=utf-8", {
        link: `${LLMS_LINK}, </docs/${slug}.md>; rel="alternate"; type="text/markdown"`
      })
    : c.notFound();
});
previewFinalRoute("/changelog", (c, look) => pages.changelogHtml(originOf(c), look));
previewFinalRoute("/issues", (c) => issuesIndexHtml(originOf(c)));
previewFinalRoute("/checks", (c) => checksIndexHtml(originOf(c)));
previewFinalRoute("/seo-myths", (c) => seoMythsHtml(originOf(c)));
app.get("/checks.md", (c) => textResponse(checksMarkdown(originOf(c)), "text/markdown; charset=utf-8"));
app.get("/checks.json", () => textResponse(JSON.stringify(checksJson()), "application/json; charset=utf-8"));
app.get("/issues/:slug", (c) => {
  const slug = c.req.param("slug");
  if (slug.endsWith(".md")) {
    const markdown = issueMarkdownText(originOf(c), slug.slice(0, -3));
    return markdown ? textResponse(markdown, "text/markdown; charset=utf-8") : c.notFound();
  }
  const newLook = c.get("look") === "new";
  const html = issueHtml(originOf(c), slug, { newLook });
  if (html && newLook) c.set("lookFinal", true);
  return html ? textResponse(html, "text/html; charset=utf-8") : c.notFound();
});
previewFinalRoute("/blog", (c, look) => pages.blogIndexHtml(originOf(c), look));
app.get("/blog/feed.xml", (c) => textResponse(pages.blogFeed(originOf(c)), "application/rss+xml; charset=utf-8"));
previewFinalRoute("/blog/:slug", (c, look) => pages.blogPostHtml(originOf(c), c.req.param("slug"), look));
previewFinalRoute("/vs/:slug", (c, look) => pages.comparisonHtml(originOf(c), c.req.param("slug"), look));
previewFinalRoute("/vs", (c, look) => growth.comparisonsIndexHtml(originOf(c), look));
app.get("/alternatives/:slug", (c) => {
  const target = MOVED_PATHS[`/alternatives/${c.req.param("slug")}`];
  return target ? c.redirect(`${target}#switching`, 301) : c.notFound();
});
previewFinalRoute("/integrations", (c, look) => growth.integrationsIndexHtml(originOf(c), c.env, look));
previewFinalRoute("/integrations/:slug", (c, look) =>
  growth.integrationHtml(originOf(c), c.req.param("slug"), c.env, look)
);
previewFinalRoute("/glossary", (c) => growth.glossaryIndexHtml(originOf(c)));
previewFinalRoute("/glossary/:slug", (c) => growth.glossaryTermHtml(originOf(c), c.req.param("slug")));
previewFinalRoute("/templates", (c) => growth.templatesIndexHtml(originOf(c)));
previewFinalRoute("/templates/:slug", (c, look) => growth.templateHtml(originOf(c), c.req.param("slug"), look));
app.get("/templates/:slug/:file", (c) => {
  const file = growth.templateDownload(c.req.param("slug"), c.req.param("file"));
  if (!file) return c.notFound();
  return textResponse(file.body, file.contentType, {
    "content-disposition": `attachment; filename="${file.filename}"`,
    "x-robots-tag": "noindex"
  });
});
previewFinalRoute("/demo", (c, look) => pages.demoHtml(originOf(c), look));
previewFinalRoute("/check", (c, look) => checkHtml(originOf(c), { teaser: teaserReportsOn(c.env), ...look }));
previewFinalRoute("/methodology", (c, look) => pages.methodologyHtml(originOf(c), c.env, look));
previewFinalRoute(
  "/pricing",
  async (c, look) =>
    pages.pricingHtml(
      originOf(c),
      ...(await Promise.all([
        loadPublicPlans(c.env, { country: dodoCountryFromRequest(c.req.raw) }).then((pricing) =>
          pricingWithExperiments(c.req.raw, c.env, pricing)
        ),
        approvedQuotes(c.env)
      ])),
      look
    ),
  { "cache-control": "private, max-age=300", vary: "cf-ipcountry" }
);
previewFinalRoute("/small-business-seo-audit", (c, look) => pages.smallBusinessSeoAuditHtml(originOf(c), look));
previewFinalRoute("/wordpress-seo-audit", async (c) =>
  (await platformPages()).wordpressSeoAuditHtml(originOf(c), c.env)
);
previewFinalRoute("/webflow-seo-audit", async (c) => (await platformPages()).webflowSeoAuditHtml(originOf(c), c.env));
app.get("/refunds", (c) => c.redirect("/terms#refunds", 301));
app.get("/bot", (c) => c.redirect("/docs/crawler", 301));
for (const path of ["/help", "/help/", "/faq"]) app.get(path, (c) => c.redirect("/docs", 301));
app.get("/help/:slug", (c) => c.redirect(`/docs/${encodeURIComponent(c.req.param("slug"))}`, 301));
app.get("/report/:id", (c) => c.redirect(`/beta/reports/${encodeURIComponent(c.req.param("id"))}`, 301));
app.get("/refund-policy", (c) => c.redirect("/terms#refunds", 301));
previewFinalRoute("/rendered-vs-static-seo-audit", (c, look) => pages.renderedVsStaticAuditHtml(originOf(c), look));
previewFinalRoute("/ai-answer-readiness", (c, look) => pages.aiAnswerReadinessHtml(originOf(c), c.env, look));
previewFinalRoute("/shopify-seo-audit", (c, look) => pages.shopifySeoAuditHtml(originOf(c), look));
previewFinalRoute("/tools", (c, look) => toolsIndexHtml(originOf(c), look));
previewFinalRoute("/about", (c, look) => pages.aboutHtml(originOf(c), look));
previewFinalRoute("/security", (c, look) => securityHtml(originOf(c), look));
app.get("/security/questionnaire.csv", () =>
  textResponse(securityQuestionnaireCsv(), "text/csv; charset=utf-8", {
    "content-disposition": 'attachment; filename="seo-fix-kit-security-questionnaire.csv"'
  })
);
for (const path of ["/trust", "/trust-center"]) app.get(path, (c) => c.redirect("/security", 301));
previewFinalRoute("/accessibility", (c, look) => accessibilityHtml(originOf(c), look));
async function listedPrices(env) {
  const keys = [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE];
  const listed = await Promise.all(keys.map((key) => listedPlanPrice(env, key).catch(() => null)));
  return Object.fromEntries(
    keys.map((key, index) => [key, listedPriceLabel(listed[index])]).filter(([, label]) => label)
  );
}

previewFinalRoute("/agencies", async (c, look) => agenciesHtml(originOf(c), c.env, await listedPrices(c.env), look));
previewFinalRoute("/press", async (c, look) => pressHtml(originOf(c), await listedPrices(c.env), look));
previewFinalRoute("/ai-prompts", (c, look) => aiPromptsHtml(originOf(c), look));
previewFinalRoute("/agent-skills", (c) => agentSkillsHtml(originOf(c)));
previewFinalRoute("/status", (c, look) => status.statusPage(originOf(c), c.env, look), { "cache-control": "no-store" });
app.get("/status/feed.xml", async (c) =>
  textResponse(
    status.statusFeed(originOf(c), await status.statusHistory(c.env)),
    "application/atom+xml; charset=utf-8",
    {
      "cache-control": "public, max-age=300"
    }
  )
);
for (const tool of FREE_TOOLS) {
  app.get(
    `/tools/${tool.slug}`,
    htmlPage((origin) => toolPageHtml(origin, tool))
  );
}

async function proofPage(c) {
  const look = { newLook: c.get("look") === "new" };
  const acceptsMarkdown =
    new URL(c.req.url).pathname === "/proof.md" || (c.req.header("accept") || "").includes("text/markdown");
  if (look.newLook && !acceptsMarkdown) c.set("lookFinal", true);
  return acceptsMarkdown
    ? textResponse(pages.proofCaseMarkdown(originOf(c)), "text/markdown; charset=utf-8")
    : textResponse(
        pages.proofCaseHtml(originOf(c), await ownSiteSpeed(c.env), await approvedQuotes(c.env), look),
        "text/html; charset=utf-8",
        {
          "cache-control": "public, max-age=900"
        }
      );
}
app.get("/proof", proofPage);
app.get("/proof.md", proofPage);

function redirectTo(target, status) {
  return (c) => {
    const { search } = new URL(c.req.url);
    return new Response(null, { status, headers: secureHeaders({ Location: `${target}${search}` }) });
  };
}
app.get("/packages", redirectTo("/pricing", 301));
for (const path of [
  "/login",
  "/signin",
  "/sign-in",
  "/signup",
  "/sign-up",
  "/register",
  "/dashboard",
  "/app",
  "/account"
]) {
  app.get(path, redirectTo("/beta", 302));
}

/** @param {any} c @returns {Promise<string | null>} the app a pending connect names, "" when none is pending, or null off the connect page. */
async function pendingConnectApp(c) {
  if (new URL(c.req.url).pathname !== "/beta/connect-ai") return null;
  return mcpOAuth
    .pendingAuthorize(c.req.raw, c.env)
    .then((response) => response.json())
    .then((payload) => (payload?.pending ? String(payload.app || "") : ""))
    .catch(() => "");
}

async function betaShell(c) {
  const shell = c.env.ASSETS.fetch(new Request(new URL("/beta-shell", c.req.url), c.req.raw));
  const connectingApp = await pendingConnectApp(c);
  const named = (html) => (connectingApp === null ? html : withPendingConnect(html, connectingApp));
  if (!wantsInlineSummary(c.req.raw)) {
    const page = withPrivateHeaders(await shell);
    if (
      connectingApp === null ||
      page.status !== 200 ||
      !(page.headers.get("content-type") || "").includes("text/html")
    )
      return page;
    const headers = new Headers(page.headers);
    headers.delete("content-length");
    return new Response(named(await page.text()), { status: page.status, statusText: page.statusText, headers });
  }
  const summary = account
    .getAccountSummary(c.req.raw, c.env, executionContext(c))
    .then(async (response) => ({ status: response.status, text: await response.text() }));
  const page = withPrivateHeaders(await shell);
  if (page.status !== 200 || !(page.headers.get("content-type") || "").includes("text/html")) return page;
  return shellWithSummary(page, summary, {
    rewrite: (html) => named(withLiveReportDomainClaims(withLiveCmsClaims(html, c.env), c.env))
  });
}
app.get("/beta", betaShell);
app.get("/beta/*", betaShell);

app.get("/", async (c) => {
  if ((c.req.header("accept") || "").includes("text/markdown")) {
    return textResponse(pages.homeMarkdown(originOf(c)), "text/markdown; charset=utf-8");
  }
  return withAssetHeaders(await c.env.ASSETS.fetch(c.req.raw), "/");
});

app.notFound(async (c) => {
  const { pathname } = new URL(c.req.url);
  if (API_PREFIXES.some((prefix) => pathname.startsWith(prefix)))
    return jsonErrorResponse(c.req.raw, { error: "Not found.", code: "NOT_FOUND" }, 404);
  const asset = await c.env.ASSETS.fetch(c.req.raw);
  if (asset.status === 404 && slashlessTarget(c.req.raw)) return c.redirect(slashlessTarget(c.req.raw), 301);
  if (asset.status === 404 && wantsJsonNotFound(c.req.raw))
    return jsonErrorResponse(c.req.raw, { error: "Not found.", code: "NOT_FOUND" }, 404);
  return withAssetHeaders(asset, pathname);
});

function slashlessTarget(request) {
  if (!["GET", "HEAD"].includes(request.method)) return "";
  const { pathname, search } = new URL(request.url);
  const trimmed = pathname.replace(/\/+$/, "");
  if (!trimmed || trimmed === pathname || trimmed.startsWith("//") || parseLocalizedPath(pathname)) return "";
  return `${trimmed}${search}`;
}

const isAppErrorCode = (code) =>
  typeof code === "string" && /^[A-Z][A-Z0-9_]+$/.test(code) && !/^(SQLITE|ERR_|E[A-Z]+$)/.test(code);

app.onError(async (error, c) => {
  if (error instanceof URIError) return malformedUrlResponse(c.req.raw);
  if (isAppErrorCode(error?.code) && [409, 503].includes(error?.httpStatus) && error?.message) {
    return jsonErrorResponse(c.req.raw, { error: error.message, code: error.code }, error.httpStatus);
  }
  const { pathname } = new URL(c.req.url);
  const reference = requestReference(c.req.raw);
  console.error(`Unhandled error on ${c.req.method} ${pathname} (ref ${reference})`, error);
  recordServerError(c, pathname, error);

  if (isPageRequest(c.req.raw)) return serverErrorPage(c.req.raw, reference);
  const appError = isAppErrorCode(error?.code) && error?.message;
  return jsonErrorResponse(
    c.req.raw,
    {
      error: appError
        ? error.message
        : `The server hit an error. Try again in a minute. If it keeps happening, email support@seofixkit.com and quote reference ${reference}.`,
      code: appError ? error.code : "INTERNAL_ERROR"
    },
    500,
    reference
  );
});

function recordServerError(c, path, error) {
  const db = c.env?.WAITLIST_DB;
  if (!db) return;
  const saved = db
    .prepare(`INSERT INTO server_errors (created_at, method, path, message) VALUES (?, ?, ?, ?)`)
    .bind(new Date().toISOString(), c.req.method, path.slice(0, 300), String(error?.message || error).slice(0, 300))
    .run()
    .catch(() => {});
  try {
    c.executionCtx.waitUntil(saved);
  } catch {
    return;
  }
}

export { app };
export { D1BackupWorkflow } from "./d1-backup-workflow.js";
export { ShopifyEgress } from "./shopify-egress-object.js";

async function workerFetch(request, env, ctx) {
  useShopifyEgress(env);
  return app.fetch(request, await withDodoProducts(withRetryingDb(env, trackDbTime(request))), ctx);
}

registerSelfFetch(workerFetch);

export default {
  async scheduled(event, env, ctx) {
    useShopifyEgress(env);
    const { runScheduledTasks, scheduledLane, scheduledTasks } = await import("./lib/scheduled.js");
    ctx.waitUntil(
      runScheduledTasks(
        env,
        scheduledTasks(env, String(event?.cron || ""), {
          data: [
            [
              "refreshLocalizedPages",
              (scheduledEnv) =>
                refreshLocalizedPages(scheduledEnv, renderEnglishPage(scheduledEnv, "https://seofixkit.com"))
            ]
          ]
        }),
        { lane: scheduledLane(String(event?.cron || "")) }
      )
    );
  },

  async queue(batch, rawEnv) {
    useShopifyEgress(rawEnv);
    const env = withRetryingDb(rawEnv);
    if (batch.queue === EMAIL_EVENTS_QUEUE) return handleEmailEvents(env, batch);
    for (const message of batch.messages) {
      const body = message.body || {};
      try {
        if (body.kind === "audit-job" && isSafeUuid(String(body.jobId || ""))) {
          await processAuditJob(env, body.jobId, {
            appOrigin: body.appOrigin || "https://seofixkit.com",
            enqueuedAt: typeof body.enqueuedAt === "string" ? body.enqueuedAt : "",
            busySince: typeof body.busySince === "string" ? body.busySince : ""
          });
        }
        if (body.kind === "large-crawl-frontier") await storeLargeCrawlFrontierChunk(env, body);
        if (body.kind === "prospect" && isSafeUuid(String(body.id || ""))) {
          await agency.processProspect(env, body.id, { appOrigin: body.appOrigin || "https://seofixkit.com" });
        }
        if (SOCIAL_LEADS_ENABLED && body.kind === "social-lead" && isSafeUuid(String(body.id || ""))) {
          const { processLead } = await import("./lib/social-leads.js");
          await processLead(env, body.id);
        }
        message.ack();
      } catch (error) {
        console.error(`Audit queue message ${message.id} failed`, error);
        message.retry();
      }
    }
  },

  fetch: workerFetch
};

const withRetryingDb = (env, onTime) =>
  env?.WAITLIST_DB ? { ...env, WAITLIST_DB: withD1Retry(env.WAITLIST_DB, { onTime }) } : env;
