import { lazy, route } from "../lib/route-kit.js";

const load_billing_dodo_webhooks = () => import("../routes/billing/dodo-webhooks.js");
const load_cms_fixes = () => import("../routes/cms-fixes.js");
const load_gohighlevel = () => import("../routes/gohighlevel.js");

const WEBHOOKS = [
  ["/api/webhooks/dodo", lazy(load_billing_dodo_webhooks, "handleDodoWebhook")],
  ["/api/webhooks/shopify", lazy(load_cms_fixes, "shopifyWebhook")],
  ["/api/webhooks/gohighlevel", lazy(load_gohighlevel, "highLevelWebhook")]
];

export const WEBHOOK_PATHS = WEBHOOKS.map(([path]) => path);

export function register(app) {
  for (const [path, handler] of WEBHOOKS) app.post(path, route(handler));
}
