import { lazy, paramRoute, route } from "../lib/route-kit.js";
import * as access from "../routes/access.js";

const load_ai_fix_verdict = () => import("../routes/ai-fix-verdict.js");
const load_ai_search_performance = () => import("../routes/ai-search-performance.js");
const load_audits = () => import("../routes/audits.js");
const load_integrations = () => import("../routes/integrations.js");
const load_large_crawls = () => import("../routes/large-crawls.js");
const load_site_notes = () => import("../routes/site-notes.js");
const load_site_profile = () => import("../routes/site-profile.js");
const load_site_segments = () => import("../routes/site-segments.js");

const ROUTES = [
  ["get", "/api/sites", route, access.listSiteClaims],
  ["post", "/api/sites/claim", route, access.createSiteClaim],
  ["post", "/api/sites/claim-bulk", route, access.createSiteClaimsBulk],
  ["post", "/api/sites/verify", route, access.verifySiteClaim],
  ["delete", "/api/sites/:host", route, access.removeSite],
  ["get", "/api/sites/:host/notes", route, lazy(load_site_notes, "getSiteNotes")],
  ["get", "/api/sites/:host/ai-fix-verdicts", route, lazy(load_ai_fix_verdict, "getAiFixVerdicts")],
  ["get", "/api/sites/:host/ai-search-performance", route, lazy(load_ai_search_performance, "getAiSearchPerformance")],
  [
    "post",
    "/api/sites/:host/ai-search-performance",
    route,
    lazy(load_ai_search_performance, "postAiSearchPerformance")
  ],
  [
    "delete",
    "/api/sites/:host/ai-search-performance",
    route,
    lazy(load_ai_search_performance, "deleteAiSearchPerformance")
  ],
  ["post", "/api/sites/:host/notes", route, lazy(load_site_notes, "postSiteNote")],
  ["delete", "/api/sites/:host/notes/:id", route, lazy(load_site_notes, "removeSiteNote")],
  ["get", "/api/sites/:host/segments", route, lazy(load_site_segments, "getSiteSegments")],
  ["put", "/api/sites/:host/segments", route, lazy(load_site_segments, "putSiteSegments")],
  ["get", "/api/sites/:host/profile", route, lazy(load_site_profile, "getSiteProfile")],
  ["put", "/api/sites/:host/profile", route, lazy(load_site_profile, "putSiteProfile")],
  ["post", "/api/audit", route, lazy(load_audits, "runPrivateAudit")],
  ["get", "/api/audit/jobs/:id", route, lazy(load_audits, "getAuditJob")],
  ["get", "/api/audit/schedules", route, lazy(load_audits, "listAuditSchedules")],
  ["post", "/api/audit/schedules", route, lazy(load_audits, "createAuditSchedule")],
  ["delete", "/api/audit/schedules/:id", route, lazy(load_audits, "deleteAuditSchedule")],
  ["put", "/api/audit/schedules/:id/clients", route, lazy(load_audits, "updateScheduleClients")],
  ["post", "/api/large-crawls", route, lazy(load_large_crawls, "createLargeRenderedCrawl")],
  ["get", "/api/large-crawls", route, lazy(load_large_crawls, "listLargeRenderedCrawls")],
  ["get", "/api/large-crawls/:id", route, lazy(load_large_crawls, "getLargeRenderedCrawl")],
  ["get", "/api/large-crawls/:id/issues/:file", route, lazy(load_large_crawls, "largeCrawlIssueCsv")],
  ["post", "/api/large-crawls/:id/retry", route, lazy(load_large_crawls, "retryLargeRenderedCrawl")],
  ["post", "/api/large-crawls/:id/batches/claim", route, lazy(load_large_crawls, "claimLargeRenderedCrawlBatch")],
  ["post", "/api/large-crawls/:id/batches/process", route, lazy(load_large_crawls, "processLargeRenderedCrawlBatch")],
  [
    "post",
    "/api/large-crawls/:id/batches/:batchId/proof",
    route,
    lazy(load_large_crawls, "saveLargeRenderedCrawlBatchProof")
  ],
  ["post", "/api/large-crawls/:id/merge", route, lazy(load_large_crawls, "markLargeRenderedCrawlReadyToMerge")],
  ["get", "/api/trackers", route, lazy(load_integrations, "listTrackers")],
  ["post", "/api/trackers", route, lazy(load_integrations, "saveTracker")],
  ["delete", "/api/trackers/:provider", paramRoute, lazy(load_integrations, "deleteTracker")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
