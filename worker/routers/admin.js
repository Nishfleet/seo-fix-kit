import { lazy, paramRoute, route } from "../lib/route-kit.js";
import * as support from "../routes/support.js";
import { adminAccessStatus, adminDeniedJson, createAdminSession, revokeAdminSession } from "../lib/auth.js";

const load_admin = () => import("../routes/admin.js");
const load_answer_model_compare = () => import("../routes/answer-model-compare.js");
const load_data_feature_check = () => import("../routes/data-feature-check.js");
const load_admin_metrics = () => import("../routes/admin-metrics.js");
const load_agency_outreach = () => import("../routes/agency-outreach.js");
const load_email_health = () => import("../routes/email-health.js");
const load_feedback = () => import("../routes/feedback.js");
const load_packaging = () => import("../routes/packaging.js");
const load_reviewer_access = () => import("../routes/reviewer-access.js");
const load_report_grants = () => import("../routes/report-grants.js");
const load_fix_apply_controls = () => import("../routes/fix-apply-controls.js");
const load_roadmap = () => import("../routes/roadmap.js");
const load_shopify_refunds = () => import("../routes/shopify-refunds.js");

const compareModelsAdmin = lazy(load_answer_model_compare, "compareModelsAdmin");

const ROUTES = [
  ["post", "/admin/session", route, createAdminSession],
  ["delete", "/admin/session", route, revokeAdminSession],
  ["post", "/admin/beta-session", route, lazy(load_admin, "createAdminBetaSession")],
  ["get", "/admin/summary", route, lazy(load_admin, "getAdminSummary")],
  ["get", "/admin/funnel", route, lazy(load_admin, "getFunnelSummary")],
  ["get", "/admin/metrics/revenue", route, lazy(load_admin_metrics, "getRevenueMetrics")],
  ["get", "/admin/leads.csv", route, lazy(load_admin, "exportLeadsCsv")],
  ["post", "/admin/invites", route, lazy(load_admin, "createInvite")],
  ["post", "/admin/ops/test-alert", route, lazy(load_admin, "sendAdminTestAlert")],
  ["post", "/admin/ai-visibility/compare-models", route, (request, env) => compareModelsAdmin(request, env)],
  ["post", "/admin/data-feature-check", route, lazy(load_data_feature_check, "dataFeatureCheckAdmin")],
  ["post", "/admin/reviewer-access", route, lazy(load_reviewer_access, "grantReviewerAccess")],
  ["delete", "/admin/reviewer-access", route, lazy(load_reviewer_access, "revokeReviewerAccess")],
  ["get", "/admin/fix-apply-controls", route, lazy(load_fix_apply_controls, "getFixApplyControls")],
  ["put", "/admin/fix-apply-controls", route, lazy(load_fix_apply_controls, "saveFixApplyControlsRoute")],
  ["get", "/admin/report-grants", route, lazy(load_report_grants, "listReportGrants")],
  ["post", "/admin/report-grants", route, lazy(load_report_grants, "createReportGrant")],
  ["delete", "/admin/report-grants/:id", paramRoute, lazy(load_report_grants, "revokeReportGrant")],
  ["get", "/admin/agency-outreach", route, lazy(load_agency_outreach, "listAgencyOutreach")],
  ["post", "/admin/agency-outreach", route, lazy(load_agency_outreach, "logAgencyOutreach")],
  ["delete", "/admin/agency-outreach/:id", paramRoute, lazy(load_agency_outreach, "deleteAgencyOutreach")],
  ["patch", "/admin/agency-outreach/:id", paramRoute, lazy(load_agency_outreach, "updateAgencyOutreach")],
  ["patch", "/admin/fix-requests/:id", route, lazy(load_admin, "updateFixRequestAdmin")],
  ["post", "/admin/account-deletions", route, lazy(load_admin, "deleteAccountAdmin")],
  ["get", "/admin/data-requests", route, lazy(load_admin, "exportSubjectAdmin")],
  ["post", "/admin/data-requests/erase", route, lazy(load_admin, "eraseSubjectAdmin")],
  ["get", "/admin/feedback", route, lazy(load_feedback, "listFeedback")],
  ["post", "/admin/feedback/:token/approve", paramRoute, lazy(load_feedback, "approveFeedback")],
  ["get", "/admin/support", route, support.listSupportTickets],
  ["patch", "/admin/support/:id", paramRoute, support.updateSupportTicket],
  ["get", "/admin/roadmap", route, lazy(load_roadmap, "listRoadmapAdmin")],
  ["post", "/admin/roadmap", route, lazy(load_roadmap, "createRoadmapItem")],
  ["patch", "/admin/roadmap/:id", paramRoute, lazy(load_roadmap, "updateRoadmapItem")],
  ["delete", "/admin/roadmap/:id", paramRoute, lazy(load_roadmap, "deleteRoadmapItem")],
  ["get", "/admin/discount-requests", route, lazy(load_packaging, "listDiscountRequests")],
  ["get", "/admin/shopify-purchases", route, lazy(load_shopify_refunds, "listShopifyPurchases")],
  ["get", "/admin/email-health", route, lazy(load_email_health, "getEmailHealth")],
  ["post", "/admin/email-suppressions", route, lazy(load_email_health, "changeEmailSuppression")],
  ["post", "/admin/shopify-refunds", route, lazy(load_shopify_refunds, "recordShopifyRefund")],
  ["post", "/admin/discount-requests/:id/approve", paramRoute, lazy(load_packaging, "approveDiscountRequest")],
  ["post", "/admin/discount-requests/:id/decline", paramRoute, lazy(load_packaging, "declineDiscountRequest")]
];

const OPEN_ADMIN_ROUTES = new Set(["POST /admin/session", "DELETE /admin/session"]);

/** @param {any} c
 * @param {() => Promise<void>} next */
async function requireAdmin(c, next) {
  if (OPEN_ADMIN_ROUTES.has(`${c.req.method} ${c.req.path}`)) return next();
  const admin = await adminAccessStatus(c.req.raw, c.env, `admin-route ${c.req.method} ${c.req.path}`);
  if (!admin.ok) return adminDeniedJson(admin);
  return next();
}

/** @param {any} app */
export function register(app) {
  app.use("/admin/*", requireAdmin);
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
