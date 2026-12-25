import { lazy, paramRoute, route } from "../lib/route-kit.js";

const load_billing_shopify_charges = () => import("../routes/billing/shopify-charges.js");
const load_cms_connect_more = () => import("../routes/cms-connect-more.js");
const load_cms_fixes = () => import("../routes/cms-fixes.js");
const load_deploy_hooks = () => import("../routes/deploy-hooks.js");
const load_integrations = () => import("../routes/integrations.js");
const load_shopify_app = () => import("../routes/shopify-app.js");
const load_wordpress_site = () => import("../routes/wordpress-site.js");

const ROUTES = [
  ["get", "/api/fix-connections", route, lazy(load_cms_fixes, "listFixConnections")],
  ["delete", "/api/fix-connections/:id", paramRoute, lazy(load_cms_fixes, "deleteFixConnection")],
  ["get", "/api/fix-connections/:id/uninstall-check", paramRoute, lazy(load_cms_fixes, "getUninstallCheck")],
  ["post", "/api/fix-connections/:id/revert-all", paramRoute, lazy(load_cms_fixes, "revertAllFixes")],
  ["post", "/api/fix-connections/wordpress/start", route, lazy(load_cms_fixes, "startWordPressConnection")],
  ["get", "/api/fix-connections/wordpress/callback", route, lazy(load_cms_fixes, "finishWordPressConnection")],
  ["post", "/api/fix-connections/shopify/start", route, lazy(load_cms_fixes, "startShopifyConnection")],
  ["get", "/api/fix-connections/shopify/callback", route, lazy(load_cms_fixes, "finishShopifyConnection")],
  ["post", "/api/fix-connections/webflow/start", route, lazy(load_cms_fixes, "startWebflowConnection")],
  ["get", "/api/fix-connections/webflow/callback", route, lazy(load_cms_fixes, "finishWebflowConnection")],
  ["post", "/api/fix-connections/hubspot/start", route, lazy(load_cms_connect_more, "startHubSpotConnection")],
  ["get", "/api/fix-connections/hubspot/callback", route, lazy(load_cms_connect_more, "finishHubSpotConnection")],
  ["post", "/api/fix-connections/wix/start", route, lazy(load_cms_connect_more, "startWixConnection")],
  ["get", "/api/fix-connections/wix/callback", route, lazy(load_cms_connect_more, "finishWixConnection")],
  ["post", "/api/fix-connections/:provider/token", paramRoute, lazy(load_cms_connect_more, "connectWithToken")],
  ["get", "/shopify", route, lazy(load_shopify_app, "launchShopifyApp")],
  ["get", "/api/shopify/callback", route, lazy(load_shopify_app, "finishShopifyInstall")],
  ["get", "/api/shopify/billing/return", route, lazy(load_billing_shopify_charges, "finishShopifyCharge")],
  ["get", "/api/reports/:id/cms-fixes", paramRoute, lazy(load_cms_fixes, "getCmsFixes")],
  ["get", "/api/reports/:id/wordpress-site", paramRoute, lazy(load_wordpress_site, "getWordPressSite")],
  [
    "post",
    "/api/reports/:id/wordpress-site/redirects",
    paramRoute,
    lazy(load_wordpress_site, "saveWordPressRedirects")
  ],
  ["post", "/api/reports/:id/wordpress-site/schema", paramRoute, lazy(load_wordpress_site, "saveWordPressSiteSchema")],
  ["post", "/api/reports/:id/wordpress-site/settings", paramRoute, lazy(load_wordpress_site, "saveWordPressSettings")],
  ["get", "/api/reports/:id/deploy-hook", paramRoute, lazy(load_deploy_hooks, "getDeployHook")],
  ["post", "/api/reports/:id/deploy-hook", paramRoute, lazy(load_deploy_hooks, "createDeployHook")],
  ["put", "/api/reports/:id/deploy-hook/secret", paramRoute, lazy(load_deploy_hooks, "saveDeploySecret")],
  ["delete", "/api/reports/:id/deploy-hook", paramRoute, lazy(load_deploy_hooks, "deleteDeployHook")],
  ["post", "/api/reports/:id/cms-fixes/preview", paramRoute, lazy(load_cms_fixes, "previewCmsFixes")],
  ["post", "/api/reports/:id/cms-fixes/apply", paramRoute, lazy(load_cms_fixes, "applyCmsFixes")],
  ["post", "/api/reports/:id/cms-fixes/:applicationId/rollback", paramRoute, lazy(load_cms_fixes, "rollbackCmsFix")],
  ["post", "/api/reports/:id/cms-fixes/:applicationId/verify", paramRoute, lazy(load_cms_fixes, "verifyCmsFix")],
  ["get", "/downloads/seo-fix-kit-connector.zip", route, lazy(load_cms_fixes, "downloadWordPressPlugin")],
  ["get", "/downloads/seo-fix-kit-connector.json", route, lazy(load_cms_fixes, "wordPressPluginUpdateInfo")],
  ["get", "/api/wordpress/dashboard", route, lazy(load_wordpress_site, "getWordPressDashboard")],
  ["get", "/api/feeds/:token/:view", paramRoute, lazy(load_integrations, "serveReportFeed")],
  ["post", "/api/hooks/deploy/:token", paramRoute, lazy(load_deploy_hooks, "receiveDeployHook")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
