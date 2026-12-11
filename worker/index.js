import { Hono } from "hono";
import { coverageResponse } from "./lib/answer-coverage.js";
import { useShopifyEgress } from "./lib/shopify-egress.js";
import { isOwnPrivatePath } from "../shared/user-pages.js";
import { isEmailConfigured } from "../shared/fulfillment.js";
import { VERSION, rootSitemap } from "../shared/audit-engine.js";
import { indexNowKeyFileBody, indexNowKeyFilePaths } from "../shared/index-now.js";
import { getRevenueMetrics } from "./routes/admin-metrics.js";
import * as admin from "./routes/admin.js";
import * as packaging from "./routes/packaging.js";
import * as shopifyRefunds from "./routes/shopify-refunds.js";
import * as account from "./routes/account.js";
import * as emailPreferences from "./routes/email-preferences.js";
import * as emailChange from "./routes/email-change.js";
import * as badges from "./routes/badges.js";
import { downloadFixKit, getFixKit } from "./routes/fix-kit.js";
import * as google from "./routes/google.js";
import * as support from "./routes/support.js";
import * as roadmap from "./routes/roadmap.js";
import * as bingWebmaster from "./routes/bing-webmaster.js";
import * as microsoftAds from "./routes/microsoft-ads.js";
import * as openaiAds from "./routes/openai-ads.js";
import * as github from "./routes/github.js";
import * as gitlab from "./routes/gitlab.js";
import * as channels from "./routes/channels.js";
import * as aiFixes from "./routes/ai-fixes.js";
import * as metaTemplates from "./routes/meta-templates.js";
import * as cmsConnectMore from "./routes/cms-connect-more.js";
import * as cmsFixes from "./routes/cms-fixes.js";
import { autopilotSettings } from "./routes/autopilot.js";
import * as proof from "./routes/proof.js";
import * as wordpressSite from "./routes/wordpress-site.js";
import * as auditWidget from "./routes/audit-widget.js";
import * as agency from "./routes/agency.js";
import * as agencyApi from "./routes/agency-api.js";
import * as agencyLeads from "./routes/agency-leads.js";
import * as bulk from "./routes/bulk.js";
import * as push from "./routes/push.js";
import * as comments from "./routes/comments.js";
import * as tours from "./routes/tours.js";
import * as savedViews from "./routes/saved-views.js";
import * as onboarding from "./routes/agency-onboarding.js";
import { json, secureHeaders, withPrivateHeaders, withScriptNonce, withSecurityHeaders } from "./lib/http.js";
import { getDeepHealth } from "./routes/health.js";
import { isSafeUuid } from "./lib/text.js";
import { apiRateLimits, rateLimitHeaders } from "./lib/api-key-caps.js";
import { betaAccessStatus, createAdminSession, revokeAdminSession } from "./lib/auth.js";
import { hasFullReportAccess, planRequiredResponse, teaserReportsOn } from "./lib/plan-access.js";
import { dodoCountryFromRequest } from "../shared/dodo.js";
import { listedPlanPrice, loadPublicPlans } from "./lib/plan-pricing.js";
import { ownRobotsTxt } from "../shared/ai-access-policy.js";
import { OFFER_KEYS } from "../shared/offers.js";
import { approvedQuotes } from "./lib/customer-quotes.js";
import { LOCALES, LOCALIZED_PATHS, localizedPath } from "../shared/localized-pages.js";
import {
  localizedPageResponse,
  localizedSitemapEntries,
  refreshLocalizedPages,
  withPageHreflang
} from "./routes/localized-pages.js";
import { runScheduledTasks, scheduledLane, scheduledTasks } from "./lib/scheduled.js";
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
import { routePath } from "hono/route";
import * as pages from "./routes/pages.js";
import { checkHtml, runPublicCheck } from "./routes/public-check.js";
import { mcpEndpoint, mcpServerCard } from "./routes/mcp.js";
import * as mcpOAuth from "./routes/mcp-oauth.js";
import * as extensionApi from "./routes/extension.js";
import { grantReviewerAccess, revokeReviewerAccess } from "./routes/reviewer-access.js";
import * as searchConsoleApi from "./routes/search-console-api.js";
import * as bingApi from "./routes/bing-api.js";
import { finishShopifyInstall, launchShopifyApp } from "./routes/shopify-app.js";
import { registerSelfFetch } from "./lib/self-fetch.js";
import { toolPageHtml, toolsIndexHtml } from "./routes/tools.js";
import { runLiveTool } from "./routes/live-tools.js";
import * as status from "./routes/status.js";
import { recordOpsReport } from "./lib/reliability.js";
import { readUpstreamStatus } from "./lib/upstream-status.js";
import { FREE_TOOLS } from "../shared/free-tools/catalog.js";
import * as passkeys from "./routes/passkeys.js";
import * as ipAllowlist from "./routes/ip-allowlist.js";
import * as workspaceSecurity from "./routes/workspace-security.js";
import * as access from "./routes/access.js";
import * as sso from "./routes/sso.js";
import * as reports from "./routes/reports.js";
import * as crawlerHits from "./routes/crawler-hits.js";
import { agentDeskOwner, agentDeskPublic, apiGetAgentDesk, ownAgentDesk } from "./routes/agent-desk.js";
import * as realVisitors from "./routes/real-visitors.js";
import * as aiTrafficApi from "./routes/ai-traffic-api.js";
import * as editorAiVisibility from "./routes/editor-ai-visibility.js";
import * as aiSearchPerformance from "./routes/ai-search-performance.js";
import * as siteNotes from "./routes/site-notes.js";
import * as aiFixVerdict from "./routes/ai-fix-verdict.js";
import * as siteSegments from "./routes/site-segments.js";
import * as siteProfile from "./routes/site-profile.js";
import * as siteSettings from "./routes/site-settings.js";
import { analyzeReportLogs } from "./routes/log-analysis.js";
import {
  apiGetCompetitorPlaybook,
  apiUploadCompetitorPlaybook,
  getCompetitorPlaybook,
  uploadCompetitorPlaybook
} from "./routes/competitor-playbook.js";
import { pingIndexingApi } from "./lib/verticals.js";
import {
  apiCreateContentBrief,
  apiDraftCheck,
  apiCustomiseContentBrief,
  apiGetContentBrief,
  apiListContentBriefs,
  apiScoreContentDraft,
  apiSaveContentDraft,
  apiContentDraftHistory,
  getContentScores,
  postReportContentBrief,
  scoreContent
} from "./routes/content-score.js";
import { buildSiteMigration, pushShopifyRedirects } from "./routes/site-migration.js";
import * as callrail from "./routes/callrail.js";
import * as integrations from "./routes/integrations.js";
import * as analyticsSources from "./routes/analytics-sources.js";
import * as bigquery from "./routes/bigquery.js";
import * as deployHooks from "./routes/deploy-hooks.js";
import * as highLevel from "./routes/gohighlevel.js";
import * as linkOpportunities from "./routes/link-opportunities.js";
import * as outreachMail from "./routes/outreach-mail.js";
import * as doNotContact from "./routes/do-not-contact.js";
import { apiPostStacks, reportPostStacks } from "./routes/post-stack.js";
import { finishLinkedinPublishConnect, postPublishAccounts } from "./routes/post-publish.js";
import * as gbpPosts from "./routes/gbp-posts.js";
import * as gbpEdits from "./routes/gbp-edits.js";
import * as reviewReplies from "./routes/review-replies.js";
import * as localReport from "./routes/local-report.js";
import * as reviewRequests from "./routes/review-requests.js";
import * as reviewSources from "./routes/review-sources.js";
import * as keywordTrends from "./routes/keyword-trends.js";
import * as serpInsights from "./routes/serp-insights.js";
import * as rankDepth from "./routes/rank-depth.js";
import { apiRankDevices, reportRankDevices } from "./routes/rank-devices.js";
import { apiRankKeywords, reportRankKeywords } from "./routes/rank-keywords.js";
import { apiContentInventory, reportContentInventory } from "./routes/content-inventory.js";
import * as research from "./routes/research.js";
import { apiRankImport, postReportRankImport } from "./routes/rank-import.js";
import { getReportFanOut, runReportFanOut } from "./routes/fan-out.js";
import { getReportTranslation, runReportTranslation } from "./routes/report-translation.js";
import { runReportAdCopy, runReportAdDraft, runReportAdsChanges } from "./routes/ad-copy.js";
import { getUiTranslation } from "./routes/ui-translation.js";
import * as aiVisibility from "./routes/ai-visibility.js";
import * as repairAgent from "./routes/repair-agent.js";
import {
  createAuditSchedule,
  deleteAuditSchedule,
  updateScheduleClients,
  getAuditJob,
  listAuditSchedules,
  processAuditJob,
  renderedFixture,
  runPrivateAudit
} from "./routes/audits.js";
import * as developerApi from "./routes/developer-api.js";
import * as shares from "./routes/shares.js";
import * as contentBriefs from "./routes/content-briefs.js";
import { webflowSeoAuditHtml, wordpressSeoAuditHtml } from "./routes/platform-pages.js";
import * as feedback from "./routes/feedback.js";
import * as retention from "./routes/retention.js";
import { apiReferenceHtml, openApiDocument } from "./routes/api-reference.js";
import { checksIndexHtml, checksJson, checksMarkdown } from "./routes/checks.js";
import { issueHtml, issueMarkdownText, issuesIndexHtml } from "./routes/issues.js";
import { helpArticleHtml, helpIndexHtml, helpInstallLinks, helpMarkdown, llmsFullText } from "./routes/help.js";
import {
  accessibilityHtml,
  agenciesHtml,
  listedPriceLabel,
  pressHtml,
  securityHtml,
  securityQuestionnaireCsv
} from "./routes/company-pages.js";
import { aiPromptsHtml } from "./routes/ai-prompts-page.js";
import * as growth from "./routes/growth-pages.js";
import {
  getBillingSummary,
  finishShopifyCharge,
  getFixPackPricingPreview,
  getPublicPlanPricing,
  handleDodoWebhook,
  openBillingPortal,
  requestFixPack,
  requestAgencyCheckout,
  requestMonitoringCheckout,
  requestRepairSprintCheckout
} from "./routes/billing.js";
import {
  apiClaimLargeRenderedCrawlBatch,
  apiCreateLargeRenderedCrawl,
  apiGetLargeRenderedCrawl,
  apiLargeCrawlIssueCsv,
  apiListLargeRenderedCrawls,
  apiMarkLargeRenderedCrawlReadyToMerge,
  apiProcessLargeRenderedCrawlBatch,
  apiRetryLargeRenderedCrawl,
  apiSaveLargeRenderedCrawlBatchProof,
  claimLargeRenderedCrawlBatch,
  createLargeRenderedCrawl,
  getLargeRenderedCrawl,
  largeCrawlIssueCsv,
  listLargeRenderedCrawls,
  markLargeRenderedCrawlReadyToMerge,
  processLargeRenderedCrawlBatch,
  retryLargeRenderedCrawl,
  saveLargeRenderedCrawlBatchProof,
  LARGE_CRAWL_FRONTIER_MESSAGE,
  storeLargeCrawlFrontierChunk
} from "./routes/large-crawls.js";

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

function route(handler) {
  return (c) => handler(c.req.raw, c.env, executionContext(c));
}

function originOf(c) {
  const url = new URL(c.req.url);
  const hostname = url.hostname.toLowerCase();
  return hostname === CANONICAL_HOST || hostname === `www.${CANONICAL_HOST}` ? CANONICAL_ORIGIN : url.origin;
}

const LLMS_LINK = '</llms.txt>; rel="describedby"; type="text/plain"';

function textResponse(body, contentType, extraHeaders = {}) {
  const llms = contentType.startsWith("text/html") ? { link: LLMS_LINK } : {};
  return new Response(body, { headers: secureHeaders({ "content-type": contentType, ...llms, ...extraHeaders }) });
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

const app = new Hono();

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
  const nonced = await withScriptNonce(c.res);
  if (nonced === c.res) return;
  c.res = undefined;
  c.res = nonced;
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
  app.get(`/${lang}`, (c) => c.redirect(`/${lang}/`, 301));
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
  json({
    ok: true,
    service: "seo-fix-kit",
    runtime: "cloudflare-worker",
    browserRun: Boolean(c.env.BROWSER),
    waitlistDb: Boolean(c.env.WAITLIST_DB),
    emailNotifications: isEmailConfigured(c.env),
    version: VERSION
  })
);
app.get("/api/status", route(status.getStatusJson));
app.all("/api/deep-health", route(getDeepHealth));
app.post("/api/ops/report", route(recordOpsReport));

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
app.post("/api/beta/monitoring-checkout", route(requestMonitoringCheckout));
app.post("/api/beta/agency-checkout", route(requestAgencyCheckout));
app.post("/api/beta/repair-sprint-checkout", route(requestRepairSprintCheckout));
app.get("/api/pricing-preview", route(getFixPackPricingPreview));
app.get("/api/public-pricing", route(getPublicPlanPricing));
app.get("/api/billing/data-allowance", route(packaging.getDataAllowance));
app.get("/api/billing/extras", route(packaging.getBillingExtras));
app.post("/api/billing/addon-checkout", route(packaging.requestAddonCheckout));
app.post("/api/billing/nonprofit-request", route(packaging.createNonprofitRequest));
app.get("/api/billing/summary", route(getBillingSummary));
app.post("/api/billing/portal", route(openBillingPortal));
app.get("/api/billing/lifecycle", route(retention.billingLifecycle));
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
app.get("/api/account/export", route(account.exportOwnAccount));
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
app.get("/api/ai-visibility/sites/:id/topics", route(aiVisibility.getAiVisibilityTopics));
app.get("/api/ai-visibility/sites/:id/sentiment", route(aiVisibility.getAiVisibilitySentiment));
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
app.get("/v1/ai-visibility/sites/:id/topics", route(aiVisibility.getAiVisibilityTopics));
app.get("/v1/ai-visibility/sites/:id/sentiment", route(aiVisibility.getAiVisibilitySentiment));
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
  "/api/reports/:id/outreach",
  "/api/reports/:id/outreach/*",
  "/api/reports/:id/reviews",
  "/api/reports/:id/review-requests",
  "/api/reports/:id/review-requests/*",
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
app.put("/api/reports/:id/outreach", route(linkOpportunities.saveReportOutreach));
app.post("/api/reports/:id/outreach/send", route(outreachMail.sendReportOutreach));
app.get("/api/reports/:id/outreach/messages", route(outreachMail.getReportOutreachMessages));
app.get("/api/reports/:id/reviews", route(reviewReplies.getReportReviews));
app.get("/api/reports/:id/review-requests", route(reviewRequests.getReportReviewRequests));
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
app.get("/roadmap", route(roadmap.showRoadmap));
app.post("/roadmap/:id/vote", paramRoute(roadmap.voteRoadmap));
app.get("/api/sso/:provider/start", paramRoute(sso.startSso));
app.get("/api/sso/:provider/callback", paramRoute(sso.finishSso));
app.get("/admin/discount-requests", route(packaging.listDiscountRequests));
app.get("/admin/shopify-purchases", route(shopifyRefunds.listShopifyPurchases));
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

app.get("/fixture/rendered-page", (c) =>
  textResponse(renderedFixture(originOf(c)), "text/html; charset=utf-8", { "x-robots-tag": "noindex, nofollow" })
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
  const localized = await localizedSitemapEntries(c.env, origin);
  const xml = rootSitemap(origin);
  return textResponse(
    localized
      ? xml
          .replace("<urlset ", '<urlset xmlns:xhtml="http://www.w3.org/1999/xhtml" ')
          .replace("</urlset>", `${localized}</urlset>`)
      : xml,
    "application/xml; charset=utf-8"
  );
});
app.get("/llms.txt", (c) => textResponse(pages.llmsText(originOf(c)), "text/plain; charset=utf-8"));
app.get("/llms-full.txt", (c) => textResponse(llmsFullText(originOf(c)), "text/plain; charset=utf-8"));

app.get("/privacy", htmlPage(pages.privacyHtml));
app.get("/support", htmlPage(pages.supportHtml));
app.get("/terms", htmlPage(pages.termsHtml));
app.get("/dpa", htmlPage(pages.dpaHtml));
for (const path of ["/.well-known/security.txt", "/security.txt"]) {
  app.get(path, (c) => textResponse(pages.securityTxt(originOf(c)), "text/plain; charset=utf-8"));
}
app.get("/docs/api", htmlPage(apiReferenceHtml));
app.get("/openapi.json", (c) =>
  textResponse(JSON.stringify(openApiDocument(originOf(c)), null, 2), "application/json; charset=utf-8", {
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=3600"
  })
);
app.get("/docs", (c) => textResponse(helpIndexHtml(originOf(c), c.req.query("q")), "text/html; charset=utf-8"));
app.get("/docs/:slug", (c) => {
  const slug = c.req.param("slug");
  if (slug.endsWith(".md")) {
    const markdown = helpMarkdown(originOf(c), slug.slice(0, -3), helpInstallLinks(c.env));
    return markdown ? textResponse(markdown, "text/markdown; charset=utf-8") : c.notFound();
  }
  const html = helpArticleHtml(originOf(c), slug, helpInstallLinks(c.env));
  return html
    ? textResponse(html, "text/html; charset=utf-8", {
        link: `${LLMS_LINK}, </docs/${slug}.md>; rel="alternate"; type="text/markdown"`
      })
    : c.notFound();
});
app.get("/changelog", htmlPage(pages.changelogHtml));
app.get("/issues", htmlPage(issuesIndexHtml));
app.get("/checks", htmlPage(checksIndexHtml));
app.get("/checks.md", (c) => textResponse(checksMarkdown(originOf(c)), "text/markdown; charset=utf-8"));
app.get("/checks.json", () => textResponse(JSON.stringify(checksJson()), "application/json; charset=utf-8"));
app.get("/issues/:slug", (c) => {
  const slug = c.req.param("slug");
  if (slug.endsWith(".md")) {
    const markdown = issueMarkdownText(originOf(c), slug.slice(0, -3));
    return markdown ? textResponse(markdown, "text/markdown; charset=utf-8") : c.notFound();
  }
  const html = issueHtml(originOf(c), slug);
  return html ? textResponse(html, "text/html; charset=utf-8") : c.notFound();
});
app.get("/blog", htmlPage(pages.blogIndexHtml));
app.get("/blog/feed.xml", (c) => textResponse(pages.blogFeed(originOf(c)), "application/rss+xml; charset=utf-8"));
app.get("/blog/:slug", (c) => {
  const html = pages.blogPostHtml(originOf(c), c.req.param("slug"));
  return html ? textResponse(html, "text/html; charset=utf-8") : c.notFound();
});
app.get("/vs/:slug", (c) => {
  const html = pages.comparisonHtml(originOf(c), c.req.param("slug"));
  return html ? textResponse(html, "text/html; charset=utf-8") : c.notFound();
});
const optionalPage = (render) => (c) => {
  const html = render(originOf(c), c.req.param("slug"));
  return html ? textResponse(html, "text/html; charset=utf-8") : c.notFound();
};
app.get("/vs", htmlPage(growth.comparisonsIndexHtml));
app.get("/alternatives/:slug", optionalPage(growth.alternativesHtml));
app.get("/integrations", htmlPage(growth.integrationsIndexHtml));
app.get("/integrations/:slug", optionalPage(growth.integrationHtml));
app.get("/glossary", htmlPage(growth.glossaryIndexHtml));
app.get("/glossary/:slug", optionalPage(growth.glossaryTermHtml));
app.get("/templates", htmlPage(growth.templatesIndexHtml));
app.get("/templates/:slug", optionalPage(growth.templateHtml));
app.get("/templates/:slug/:file", (c) => {
  const file = growth.templateDownload(c.req.param("slug"), c.req.param("file"));
  if (!file) return c.notFound();
  return textResponse(file.body, file.contentType, {
    "content-disposition": `attachment; filename="${file.filename}"`,
    "x-robots-tag": "noindex"
  });
});
app.get("/demo", htmlPage(pages.demoHtml));
app.get("/check", htmlPage(checkHtml));
app.get("/methodology", htmlPage(pages.methodologyHtml));
app.get("/pricing", async (c) =>
  textResponse(
    pages.pricingHtml(
      originOf(c),
      await loadPublicPlans(c.env, { country: dodoCountryFromRequest(c.req.raw) }),
      await approvedQuotes(c.env)
    ),
    "text/html; charset=utf-8",
    { "cache-control": "private, max-age=300", vary: "cf-ipcountry" }
  )
);
app.get("/small-business-seo-audit", htmlPage(pages.smallBusinessSeoAuditHtml));
app.get("/wordpress-seo-audit", (c) =>
  textResponse(wordpressSeoAuditHtml(originOf(c), c.env), "text/html; charset=utf-8")
);
app.get("/webflow-seo-audit", (c) => textResponse(webflowSeoAuditHtml(originOf(c), c.env), "text/html; charset=utf-8"));
app.get("/refunds", (c) => c.redirect("/terms#refunds", 301));
app.get("/bot", (c) => c.redirect("/docs/crawler", 301));
for (const path of ["/help", "/help/", "/faq"]) app.get(path, (c) => c.redirect("/docs", 301));
app.get("/help/:slug", (c) => c.redirect(`/docs/${encodeURIComponent(c.req.param("slug"))}`, 301));
app.get("/report/:id", (c) => c.redirect(`/beta/reports/${encodeURIComponent(c.req.param("id"))}`, 301));
app.get("/refund-policy", (c) => c.redirect("/terms#refunds", 301));
app.get("/rendered-vs-static-seo-audit", htmlPage(pages.renderedVsStaticAuditHtml));
app.get("/ai-answer-readiness", htmlPage(pages.aiAnswerReadinessHtml));
app.get("/shopify-seo-audit", htmlPage(pages.shopifySeoAuditHtml));
app.get("/tools", htmlPage(toolsIndexHtml));
app.get("/about", htmlPage(pages.aboutHtml));
app.get("/security", htmlPage(securityHtml));
app.get("/security/questionnaire.csv", () =>
  textResponse(securityQuestionnaireCsv(), "text/csv; charset=utf-8", {
    "content-disposition": 'attachment; filename="seo-fix-kit-security-questionnaire.csv"'
  })
);
for (const path of ["/trust", "/trust-center"]) app.get(path, (c) => c.redirect("/security", 301));
app.get("/accessibility", htmlPage(accessibilityHtml));
async function listedPrices(env) {
  const keys = [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE];
  const listed = await Promise.all(keys.map((key) => listedPlanPrice(env, key).catch(() => null)));
  return Object.fromEntries(
    keys.map((key, index) => [key, listedPriceLabel(listed[index])]).filter(([, label]) => label)
  );
}

app.get("/agencies", async (c) =>
  textResponse(agenciesHtml(originOf(c), c.env, await listedPrices(c.env)), "text/html; charset=utf-8")
);
app.get("/press", async (c) =>
  textResponse(pressHtml(originOf(c), await listedPrices(c.env)), "text/html; charset=utf-8")
);
app.get("/ai-prompts", htmlPage(aiPromptsHtml));
app.get("/status", async (c) => {
  const [current, history, upstream] = await Promise.all([
    status.serviceStatus(c.env),
    status.statusHistory(c.env),
    readUpstreamStatus(c.env)
  ]);
  return textResponse(status.statusHtml(originOf(c), current, history, upstream), "text/html; charset=utf-8", {
    "cache-control": "no-store"
  });
});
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
  const acceptsMarkdown =
    new URL(c.req.url).pathname === "/proof.md" || (c.req.header("accept") || "").includes("text/markdown");
  return acceptsMarkdown
    ? textResponse(pages.proofCaseMarkdown(originOf(c)), "text/markdown; charset=utf-8")
    : textResponse(
        pages.proofCaseHtml(originOf(c), await ownSiteSpeed(c.env), await approvedQuotes(c.env)),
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

async function betaShell(c) {
  return withPrivateHeaders(await c.env.ASSETS.fetch(new Request(new URL("/beta-shell", c.req.url), c.req.raw)));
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
  if (API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return json({ error: "Not found." }, 404);
  return withAssetHeaders(await c.env.ASSETS.fetch(c.req.raw), pathname);
});

const isAppErrorCode = (code) =>
  typeof code === "string" && /^[A-Z][A-Z0-9_]+$/.test(code) && !/^(SQLITE|ERR_|E[A-Z]+$)/.test(code);

app.onError((error, c) => {
  if (error instanceof URIError) return json({ error: "This URL is malformed. Check the address and try again." }, 400);
  if (isAppErrorCode(error?.code) && [409, 503].includes(error?.httpStatus) && error?.message) {
    return json({ error: error.message, code: error.code }, error.httpStatus);
  }
  const { pathname } = new URL(c.req.url);
  console.error(`Unhandled error on ${c.req.method} ${pathname}`, error);
  recordServerError(c, pathname, error);
  return json(
    {
      error:
        isAppErrorCode(error?.code) && error?.message
          ? error.message
          : "The server hit an error. Try again in a minute. If it keeps happening, email support@seofixkit.com."
    },
    500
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

function workerFetch(request, env, ctx) {
  useShopifyEgress(env);
  return app.fetch(request, withRetryingDb(env, trackDbTime(request)), ctx);
}

registerSelfFetch(workerFetch);

export default {
  async scheduled(event, env, ctx) {
    useShopifyEgress(env);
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
        if (body.kind === LARGE_CRAWL_FRONTIER_MESSAGE) await storeLargeCrawlFrontierChunk(env, body);
        if (body.kind === "prospect" && isSafeUuid(String(body.id || ""))) {
          await agency.processProspect(env, body.id, { appOrigin: body.appOrigin || "https://seofixkit.com" });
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
