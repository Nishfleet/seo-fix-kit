import { lazy, route } from "../lib/route-kit.js";

const load_social_leads = () => import("../routes/social-leads.js");

const ROUTES = [
  ["get", "/api/social-leads", route, lazy(load_social_leads, "socialLeads")],
  ["post", "/api/social-leads", route, lazy(load_social_leads, "socialLeads")],
  ["put", "/api/social-leads/settings", route, lazy(load_social_leads, "socialLeads")],
  ["post", "/api/social-leads/scan", route, lazy(load_social_leads, "socialLeads")],
  ["patch", "/api/social-leads/:id", route, lazy(load_social_leads, "socialLeads")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
