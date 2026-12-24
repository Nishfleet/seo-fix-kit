import { lazy, route } from "../lib/route-kit.js";

const load_page_search = () => import("../routes/page-search.js");
const load_review_requests = () => import("../routes/review-requests.js");
const load_shares = () => import("../routes/shares.js");
const load_tours = () => import("../routes/tours.js");
const load_ui_translation = () => import("../routes/ui-translation.js");

const ROUTES = [
  ["get", "/api/search/pages", route, lazy(load_page_search, "searchPages")],
  ["put", "/api/review-requests/sms", route, lazy(load_review_requests, "saveSmsSender")],
  ["delete", "/api/review-requests/sms", route, lazy(load_review_requests, "removeSmsSender")],
  ["get", "/api/branding", route, lazy(load_shares, "getReportBranding")],
  ["post", "/api/branding", route, lazy(load_shares, "saveReportBranding")],
  ["get", "/rv/:token", route, lazy(load_review_requests, "followReviewLink")],
  ["get", "/api/tours", route, lazy(load_tours, "listTours")],
  ["post", "/api/tours/:tour/seen", route, lazy(load_tours, "markTourSeen")],
  ["get", "/api/ui-translations", route, lazy(load_ui_translation, "listUiLanguages")],
  ["get", "/api/ui-translations/:language", route, lazy(load_ui_translation, "getUiTranslation")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
