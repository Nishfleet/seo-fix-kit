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
    .array(z.object({ from: z.string().max(300), to: z.string().max(2048), code: z.number().int().optional() }))
    .min(1)
    .max(200)
});
const SchemaBody = body({ connectionId: text(64), jsonLd: z.string().max(20000) });
const SettingsBody = body({ connectionId: text(64), autoRedirects: z.boolean() });

async function wordpressContext(request, env, params, connectionId) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context;
  const resolved = await connectionForReport(env, context, connectionId);
  if (resolved.response) return resolved;
  if (resolved.connection.provider !== "wordpress")
    return { response: jsonNoStore({ error: "Redirects and site schema need the WordPress connection." }, 400) };
  return { ...context, connection: resolved.connection };
}

const pluginError = (error) =>
  jsonNoStore(
    {
      error: /rest_no_route|404/.test(String(error?.code || error?.status || ""))
        ? "Update the SEO Fix Kit Connector plugin to its latest version for redirects and site schema."
        : `WordPress did not answer: ${String(error?.message || error).slice(0, 200)}`
    },
    502
  );

export async function getWordPressSite(request, env, params) {
  const connectionId = new URL(request.url).searchParams.get("connectionId") || "";
  const context = await wordpressContext(request, env, params, connectionId);
  if (context.response) return context.response;
  const urls = (context.report.pages || [])
    .filter((page) => page.ok !== false)
    .map((page) => page.finalUrl || page.url);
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
      autoRedirects: typeof settings?.autoRedirects === "boolean" ? settings.autoRedirects : null
    });
  } catch (error) {
    return pluginError(error);
  }
}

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
    if (error?.status === 400) return jsonNoStore({ error: error.message }, 400);
    return pluginError(error);
  }
}

export async function saveWordPressSiteSchema(request, env, params) {
  const parsed = await parseJsonBody(request, SchemaBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const context = await wordpressContext(request, env, params, parsed.data.connectionId);
  if (context.response) return context.response;
  try {
    return jsonNoStore({
      ok: true,
      siteSchema: await wordpressSiteSchema(customerSiteRequest, context.connection, parsed.data.jsonLd)
    });
  } catch (error) {
    if (error?.status === 400) return jsonNoStore({ error: error.message }, 400);
    return pluginError(error);
  }
}

export async function saveWordPressSettings(request, env, params) {
  const parsed = await parseJsonBody(request, SettingsBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const context = await wordpressContext(request, env, params, parsed.data.connectionId);
  if (context.response) return context.response;
  try {
    const settings = await wordpressSiteSettings(customerSiteRequest, context.connection, {
      autoRedirects: parsed.data.autoRedirects
    });
    return jsonNoStore({ ok: true, autoRedirects: settings?.autoRedirects !== false });
  } catch (error) {
    return pluginError(error);
  }
}
