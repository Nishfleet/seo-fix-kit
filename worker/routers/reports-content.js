import { lazy, paramRoute, route } from "../lib/route-kit.js";

const load_ai_fixes = () => import("../routes/ai-fixes.js");
const load_content_briefs = () => import("../routes/content-briefs.js");
const load_content_inventory = () => import("../routes/content-inventory.js");
const load_content_score = () => import("../routes/content-score.js");
const load_data_assets = () => import("../routes/data-assets.js");
const load_fan_out = () => import("../routes/fan-out.js");
const load_meta_templates = () => import("../routes/meta-templates.js");
const load_post_stack = () => import("../routes/post-stack.js");
const load_proof = () => import("../routes/proof.js");
const load_report_translation = () => import("../routes/report-translation.js");
const load_reports = () => import("../routes/reports.js");
const load_research = () => import("../routes/research.js");
const load_site_migration = () => import("../routes/site-migration.js");

const ROUTES = [
  ["get", "/api/reports/:id/content-policy", route, lazy(load_reports, "contentPolicy")],
  ["put", "/api/reports/:id/content-policy", route, lazy(load_reports, "contentPolicy")],
  ["get", "/api/reports/:id/content-score", route, lazy(load_content_score, "getContentScores")],
  ["post", "/api/reports/:id/content-score", route, lazy(load_content_score, "scoreContent")],
  ["post", "/api/reports/:id/content-brief", route, lazy(load_content_score, "postReportContentBrief")],
  ["get", "/api/reports/:id/content-briefs", route, lazy(load_content_briefs, "listSiteBriefs")],
  ["post", "/api/reports/:id/content-briefs", route, lazy(load_content_briefs, "planSiteBrief")],
  ["get", "/api/reports/:id/content-briefs/:briefId", route, lazy(load_content_briefs, "getSiteBrief")],
  ["patch", "/api/reports/:id/content-briefs/:briefId", route, lazy(load_content_briefs, "updateSiteBrief")],
  ["delete", "/api/reports/:id/content-briefs/:briefId", route, lazy(load_content_briefs, "deleteSiteBrief")],
  ["put", "/api/reports/:id/content-briefs/:briefId/draft", route, lazy(load_content_briefs, "saveSiteBriefDraft")],
  ["get", "/api/reports/:id/content-briefs/:briefId/drafts", route, lazy(load_content_briefs, "getSiteBriefDrafts")],
  ["post", "/api/reports/:id/content-briefs/:briefId/share", route, lazy(load_content_briefs, "shareSiteBrief")],
  ["delete", "/api/reports/:id/content-briefs/:briefId/share", route, lazy(load_content_briefs, "shareSiteBrief")],
  ["post", "/api/reports/:id/migration", route, lazy(load_site_migration, "buildSiteMigration")],
  ["post", "/api/reports/:id/migration/shopify", route, lazy(load_site_migration, "pushShopifyRedirects")],
  ["get", "/api/reports/:id/data-assets", route, lazy(load_data_assets, "getReportDataAssets")],
  ["get", "/api/reports/:id/content-inventory", route, lazy(load_content_inventory, "reportContentInventory")],
  ["get", "/api/reports/:id/research", route, lazy(load_research, "getResearchStatus")],
  ["get", "/api/reports/:id/post-stacks", route, lazy(load_post_stack, "reportPostStacks")],
  ["post", "/api/reports/:id/post-stacks", route, lazy(load_post_stack, "reportPostStacks")],
  ["post", "/api/reports/:id/post-stacks/check", route, lazy(load_post_stack, "reportPostStacks")],
  ["put", "/api/reports/:id/post-stacks/:stackId", route, lazy(load_post_stack, "reportPostStacks")],
  ["post", "/api/reports/:id/post-stacks/:stackId/index", route, lazy(load_post_stack, "reportPostStacks")],
  ["post", "/api/reports/:id/post-stacks/:stackId/publish", route, lazy(load_post_stack, "reportPostStacks")],
  ["get", "/api/reports/:id/fan-out", route, lazy(load_fan_out, "getReportFanOut")],
  ["get", "/api/reports/:id/translations/:language", route, lazy(load_report_translation, "getReportTranslation")],
  ["get", "/api/reports/:id/golden-pages", paramRoute, lazy(load_ai_fixes, "getGoldenPages")],
  ["get", "/api/reports/:id/meta-templates", paramRoute, lazy(load_meta_templates, "getMetaTemplates")],
  ["post", "/api/reports/:id/meta-templates", paramRoute, lazy(load_meta_templates, "saveMetaTemplates")],
  ["post", "/api/reports/:id/split-tests", paramRoute, lazy(load_proof, "startSplitTest")],
  ["post", "/api/reports/:id/split-tests/:testId/end", paramRoute, lazy(load_proof, "endSplitTest")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
