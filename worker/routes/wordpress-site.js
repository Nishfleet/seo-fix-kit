import { DashboardError, setDashboardKey, wordpressDashboardData } from "../lib/wordpress-dashboard.js";
import { buildSiteSchema, suggestRedirect } from "../../shared/fix-apply/site-tools.js";
import {
  wordpressNotFound,
  wordpressRedirects,
  wordpressSiteSchema,
  wordpressSiteSettings
} from "../../shared/fix-apply/wordpress.js";
import { customerSiteRequest } from "../lib/fix-connections.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";
import { connectionForReport, unlockedReportContext } from "./cms-fixes.js";

const RedirectBody = body({
  connectionId: text(64),
  redirects: z
    .array(
      z.object({
        from: z.string().max(300),
        to: z.string().max(2048),
        code: z.number().int().optional(),
        expect: z.string().max(2048).nullable().optional()
      })
    )
    .min(1)
    .max(200)
});
const SchemaBody = body({
  connectionId: text(64),
  jsonLd: z.string().max(20000),
  expected: z.string().max(100000).optional()
});
const DASHBOARD_ORIGIN = "https://seofixkit.com";

const SettingsBody = body({
  connectionId: text(64),
  autoRedirects: z.boolean().optional(),
  dashboard: z.boolean().optional(),
  ga4Id: z
    .string()
    .max(20)
    .regex(/^([Gg]-[A-Za-z0-9]{4,15})?$/, "A GA4 measurement ID looks like G-ABC123XYZ.")
    .optional()
});

/** @typedef {import("./cms-fixes/common.js").FixContext & { connection: import("./cms-fixes/common.js").LoadedConnection }} WordPressContext */

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {string} connectionId
 * @returns {Promise<import("./cms-fixes/common.js").FixRefusal | WordPressContext>} */
async function wordpressContext(request, env, params, connectionId) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context;
  const resolved = await connectionForReport(env, context, connectionId);
  if (resolved.response) return resolved;
  if (resolved.connection.provider !== "wordpress")
    return { response: jsonNoStore({ error: "Redirects and site schema need the WordPress connection." }, 400) };
  return { ...context, connection: resolved.connection };
}

/** @param {unknown} error */
const pluginError = (error) =>
  jsonNoStore(
    {
      error: /rest_no_route|404/.test(
        String(
          /** @type {{ code?: unknown } | undefined} */ (error)?.code ||
            /** @type {{ status?: unknown } | undefined} */ (error)?.status ||
            ""
        )
      )
        ? "Update the SEO Fix Kit Connector plugin to its latest version for redirects and site schema."
        : `WordPress did not answer: ${String(/** @type {Error | undefined} */ (error)?.message || error).slice(0, 200)}`
    },
    502
  );

/** @param {Request} request @param {Env} env @param {Record<string, string>} params */
export async function getWordPressSite(request, env, params) {
  const connectionId = new URL(request.url).searchParams.get("connectionId") || "";
  const context = await wordpressContext(request, env, params, connectionId);
  if (context.response) return context.response;
  const urls = (context.report.pages || [])
    .filter((page) => page.ok !== false)
    .map((page) => /** @type {string} suggestRedirect skips what is not a URL */ (page.finalUrl || page.url));
  try {
    const [notFound, redirects, siteSchema, settings] = await Promise.all([
      wordpressNotFound(customerSiteRequest, context.connection),
      wordpressRedirects(customerSiteRequest, context.connection),
      wordpressSiteSchema(customerSiteRequest, context.connection),
      wordpressSiteSettings(customerSiteRequest, context.connection).catch(() => null)
    ]);
    return jsonNoStore({
      ok: true,
      notFound: notFound.map((item) => ({ ...item, suggestion: suggestRedirect(item.path, urls) })),
      redirects,
      siteSchema,
      siteSchemaDraft: buildSiteSchema(context.report),
      autoRedirects: typeof settings?.autoRedirects === "boolean" ? settings.autoRedirects : null,
      dashboard: typeof settings?.dashboard === "boolean" ? settings.dashboard : null,
      ga4Id: typeof settings?.ga4Id === "string" ? settings.ga4Id : null,
      ga4Elsewhere: Boolean(settings?.ga4Elsewhere)
    });
  } catch (error) {
    return pluginError(error);
  }
}

/** @param {Request} request @param {Env} env @param {Record<string, string>} params */
export async function saveWordPressRedirects(request, env, params) {
  const parsed = await parseJsonBody(request, RedirectBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const context = await wordpressContext(request, env, params, parsed.data.connectionId);
  if (context.response) return context.response;
  try {
    return jsonNoStore({
      ok: true,
      redirects: await wordpressRedirects(customerSiteRequest, context.connection, parsed.data.redirects)
    });
  } catch (error) {
    const failure = /** @type {import("../../shared/fix-apply/types").StatusError | undefined} */ (error);
    if (failure?.status === 400 || failure?.status === 409)
      return jsonNoStore({ error: failure.message }, failure.status);
    return pluginError(error);
  }
}

/** @param {Request} request @param {Env} env @param {Record<string, string>} params */
export async function saveWordPressSiteSchema(request, env, params) {
  const parsed = await parseJsonBody(request, SchemaBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const context = await wordpressContext(request, env, params, parsed.data.connectionId);
  if (context.response) return context.response;
  try {
    return jsonNoStore({
      ok: true,
      siteSchema: await wordpressSiteSchema(
        customerSiteRequest,
        context.connection,
        parsed.data.jsonLd,
        parsed.data.expected
      )
    });
  } catch (error) {
    const failure = /** @type {import("../../shared/fix-apply/types").StatusError | undefined} */ (error);
    if (failure?.status === 400 || failure?.status === 409)
      return jsonNoStore({ error: failure.message }, failure.status);
    return pluginError(error);
  }
}

/** @param {Request} request @param {Env} env @param {Record<string, string>} params */
export async function saveWordPressSettings(request, env, params) {
  const parsed = await parseJsonBody(request, SettingsBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const context = await wordpressContext(request, env, params, parsed.data.connectionId);
  if (context.response) return context.response;
  /** @type {Record<string, unknown>} */
  const update = {};
  if (parsed.data.autoRedirects !== undefined) update.autoRedirects = parsed.data.autoRedirects;
  if (parsed.data.ga4Id !== undefined) update.ga4Id = parsed.data.ga4Id.toUpperCase();
  if (parsed.data.dashboard !== undefined) {
    const token = await setDashboardKey(env, context.connection.id, Boolean(parsed.data.dashboard));
    update.dashboardUrl = token ? `${DASHBOARD_ORIGIN}/api/wordpress/dashboard` : "";
    update.dashboardToken = token;
    update.dashboardConnection = token ? context.connection.id : "";
  }
  try {
    const settings = await wordpressSiteSettings(customerSiteRequest, context.connection, update);
    return jsonNoStore({
      ok: true,
      autoRedirects: settings?.autoRedirects !== false,
      dashboard: Boolean(settings?.dashboard),
      ga4Id: String(settings?.ga4Id || ""),
      ga4Elsewhere: Boolean(settings?.ga4Elsewhere)
    });
  } catch (error) {
    return pluginError(error);
  }
}

/** @param {Request} request @param {Env} env */
export async function getWordPressDashboard(request, env) {
  const url = new URL(request.url);
  const auth = request.headers.get("authorization") || "";
  try {
    const data = await wordpressDashboardData(env, {
      connectionId: url.searchParams.get("connection") || "",
      token: auth.startsWith("Bearer ") ? auth.slice(7).trim() : "",
      appOrigin: DASHBOARD_ORIGIN
    });
    return jsonNoStore(data);
  } catch (error) {
    if (error instanceof DashboardError) return jsonNoStore({ error: error.message }, error.status);
    return jsonNoStore({ error: "Google Search Console didn't answer. Try again later." }, 502);
  }
}
