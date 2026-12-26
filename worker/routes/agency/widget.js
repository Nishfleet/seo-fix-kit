/** @description The audit widget's settings: which report areas the agency's embedded widget shows. */
import { WIDGET_AREAS } from "../../../shared/agency-kit.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { parseJson } from "../../lib/text.js";
import { body, parseJsonBody, z } from "../../lib/validation.js";
import { agencyAccess } from "./common.js";

const WidgetSettingsBody = body({ areas: z.array(z.string().max(40)).max(20).nullish() });

/** @param {Request} request
 * @param {Env} env */
export async function saveWidgetSettings(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, WidgetSettingsBody);
  if (parsed.error) return json(parsed.error, 400);
  const areas = WIDGET_AREAS.filter((area) => (parsed.data.areas || []).includes(area));
  await env.WAITLIST_DB.prepare(`UPDATE audit_widgets SET areas_json = ? WHERE owner_email = ?`)
    .bind(JSON.stringify(areas), gate.owner)
    .run();
  return jsonNoStore({ ok: true, areas });
}

/** @param {Request} request
 * @param {Env} env */
export async function getWidgetSettings(request, env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT areas_json FROM audit_widgets WHERE owner_email = ? AND revoked_at IS NULL`
  )
    .bind(gate.owner)
    .first();
  return jsonNoStore({ ok: true, active: Boolean(row), areas: parseJson(row?.areas_json, []), allAreas: WIDGET_AREAS });
}
