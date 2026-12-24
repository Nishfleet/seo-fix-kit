import { badgeRoute, lazy } from "../lib/route-kit.js";

const load_audit_widget = () => import("../routes/audit-widget.js");
const load_badges = () => import("../routes/badges.js");

const ROUTES = [
  ["delete", "/api/badges/:id", badgeRoute, lazy(load_badges, "revokeScoreBadge")],
  ["get", "/badge/:file{[a-f0-9]+\\.svg}", badgeRoute, lazy(load_badges, "serveBadgeSvg")],
  ["get", "/score/:id/card.png", badgeRoute, lazy(load_badges, "serveScoreCard")],
  ["get", "/score/:id", badgeRoute, lazy(load_badges, "showScorePage")],
  ["get", "/api/widget", badgeRoute, lazy(load_audit_widget, "getAuditWidget")],
  ["post", "/api/widget", badgeRoute, lazy(load_audit_widget, "createAuditWidget")],
  ["delete", "/api/widget", badgeRoute, lazy(load_audit_widget, "revokeAuditWidget")],
  ["get", "/embed/:id", badgeRoute, lazy(load_audit_widget, "showWidgetPage")],
  ["post", "/api/embed/:id/check", badgeRoute, lazy(load_audit_widget, "runWidgetCheck")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
