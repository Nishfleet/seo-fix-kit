import { lazy, paramRoute, route } from "../lib/route-kit.js";

const load_ai_fixes = () => import("../routes/ai-fixes.js");
const load_crawler_hits = () => import("../routes/crawler-hits.js");
const load_editor_ai_visibility = () => import("../routes/editor-ai-visibility.js");
const load_log_analysis = () => import("../routes/log-analysis.js");
const load_real_visitors = () => import("../routes/real-visitors.js");
const load_repair_agent = () => import("../routes/repair-agent.js");
const load_reports = () => import("../routes/reports.js");

const ROUTES = [
  ["get", "/api/reports/:id/repair-queue", route, lazy(load_repair_agent, "getRepairQueue")],
  ["patch", "/api/reports/:id/repair-queue", route, lazy(load_repair_agent, "saveRepairQueue")],
  ["post", "/api/reports/:id/repair-actions", route, lazy(load_repair_agent, "createRepairAction")],
  ["post", "/api/reports/:id/log-analysis", route, lazy(load_log_analysis, "analyzeReportLogs")],
  ["post", "/api/reports/:id/crawler-beacon", route, lazy(load_crawler_hits, "createCrawlerBeacon")],
  ["get", "/api/reports/:id/crawler-hits", route, lazy(load_crawler_hits, "getCrawlerHits")],
  ["post", "/api/reports/:id/bing-ai-performance", route, lazy(load_crawler_hits, "analyzeBingAiExport")],
  ["post", "/api/reports/:id/rum-key", route, lazy(load_real_visitors, "createRumKey")],
  ["get", "/api/reports/:id/real-visitors", route, lazy(load_real_visitors, "getRealVisitors")],
  ["get", "/api/reports/:id/content-ai-visibility", route, lazy(load_editor_ai_visibility, "getEditorAiVisibility")],
  [
    "get",
    "/api/reports/:id/repair-actions/:actionId/proof.md",
    route,
    lazy(load_repair_agent, "getRepairActionProofReceipt")
  ],
  ["patch", "/api/reports/:id/repair-actions/:actionId", route, lazy(load_repair_agent, "updateRepairAction")],
  ["patch", "/api/reports/:id/repair-proposals/:proposalId", route, lazy(load_reports, "updateRepairProposalApproval")],
  ["get", "/api/reports/:id/ai-fixes", paramRoute, lazy(load_ai_fixes, "getAiFixes")],
  ["post", "/api/reports/:id/ai-fixes/generate", paramRoute, lazy(load_ai_fixes, "generateAiFixes")],
  ["post", "/api/reports/:id/ai-fixes/review", paramRoute, lazy(load_ai_fixes, "reviewAiFixes")],
  ["post", "/api/reports/:id/ai-fixes/schema-from-url", paramRoute, lazy(load_ai_fixes, "startSchemaFromUrl")],
  ["post", "/api/reports/:id/assistant", paramRoute, lazy(load_ai_fixes, "askReportAssistant")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
