import { TEMPLATE_LIMITS, guessShopName, pageTypeCounts, templateOps } from "../../shared/meta-templates.js";
import { jsonNoStore } from "../lib/http.js";
import { loadConnection } from "../lib/fix-connections.js";
import { loadTemplateSet, publicTemplateSet, saveTemplateSet } from "../lib/meta-templates.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";
import { unlockedReportContext } from "./cms-fixes.js";

/** @typedef {import("./ai-fixes.js").FixContext} FixContext */
/** @typedef {Exclude<FixContext, { response: Response }>} ReadyContext */

const TemplateBody = body({
  templates: z
    .array(
      z.object({
        pageType: z.string().max(40),
        field: z.string().max(20),
        template: z.string().max(TEMPLATE_LIMITS.chars),
        replaceExisting: z.boolean().optional()
      })
    )
    .max(TEMPLATE_LIMITS.templates),
  shop: z.string().max(80).optional(),
  brand: z.string().max(80).optional(),
  autoApply: z.boolean().optional(),
  connectionId: text(64).optional()
});

/** @param {ReadyContext} context @param {import("../lib/meta-templates.js").TemplateSetRow | null} row */
function view(context, row) {
  const set = publicTemplateSet(row);
  const { ops, samples, skipped } = templateOps(context.report, set.templates, set);
  return {
    ok: true,
    ...set,
    defaultShop: guessShopName(context.report),
    pageTypes: pageTypeCounts(context.report),
    changeCount: ops.length,
    samples,
    skipped
  };
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function getMetaTemplates(request, env, params) {
  const context = /** @type {FixContext} */ (await unlockedReportContext(request, env, params.id));
  if (context.response) return context.response;
  return jsonNoStore(view(context, await loadTemplateSet(env, context.access.ownerEmail, context.siteHost)));
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function saveMetaTemplates(request, env, params) {
  const context = /** @type {FixContext} */ (await unlockedReportContext(request, env, params.id));
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, TemplateBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { templates, shop = "", brand = "", autoApply = false, connectionId = "" } = parsed.data;
  if (autoApply) {
    let connection;
    try {
      connection = connectionId ? await loadConnection(env, context.access.ownerEmail, connectionId) : null;
    } catch {
      connection = null;
    }
    if (!connection || connection.siteHost !== context.siteHost)
      return jsonNoStore({ error: "Connect your CMS first, so new pages can get the templates each week." }, 409);
  }
  const row = await saveTemplateSet(env, {
    ownerEmail: context.access.ownerEmail,
    siteHost: context.siteHost,
    reportId: context.reportId,
    templates,
    shop: shop.trim(),
    brand: brand.trim(),
    autoApply,
    connectionId: autoApply ? connectionId : ""
  });
  return jsonNoStore(view(context, row));
}
