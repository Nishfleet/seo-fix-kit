import { lazy, paramRoute, route } from "../lib/route-kit.js";

const load_extension = () => import("../routes/extension.js");
const extensionPreflight = lazy(load_extension, "extensionPreflight");

const ROUTES = [
  ["get", "/api/extension/page", route, lazy(load_extension, "getExtensionPage")],
  ["post", "/api/extension/fixes/:id", paramRoute, lazy(load_extension, "reviewExtensionFix")],
  ["post", "/api/extension/recheck", route, lazy(load_extension, "recheckExtensionPage")]
];

export function register(app) {
  for (const [, path] of ROUTES) app.options(path, extensionPreflight);
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
