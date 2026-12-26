import { fixApplyHold, openControls, parseControls } from "../../shared/fix-apply/controls.js";
import { jsonNoStore } from "./http.js";
import { parseJson } from "./text.js";

/** @typedef {import("../../shared/fix-apply/controls.js").FixApplyControls} FixApplyControls */

export const FIX_PROVIDERS = [
  "wordpress",
  "shopify",
  "webflow",
  "ghost",
  "contentful",
  "sanity",
  "hubspot",
  "wix",
  "bigcommerce",
  "magento",
  "strapi",
  "storyblok",
  "duda",
  "payload",
  "datocms",
  "github",
  "gitlab",
  "google-business"
];

export const BUSINESS_PROFILE = { provider: "google-business", label: "Google Business Profile" };

/** @param {Env} env @returns {Promise<{ controls: FixApplyControls, updatedBy: string, updatedAt: string | null }>} */
export async function loadFixApplyControls(env) {
  const row = /** @type {{ controls_json: string, updated_by: string, updated_at: string } | null} */ (
    await env.WAITLIST_DB.prepare(
      "SELECT controls_json, updated_by, updated_at FROM fix_apply_controls WHERE id = 1"
    ).first()
  );
  if (!row) return { controls: openControls(), updatedBy: "", updatedAt: null };
  const parsed = parseControls(parseJson(row.controls_json, {}), FIX_PROVIDERS);
  if ("error" in parsed) {
    return {
      controls: { ...openControls(), paused: true, reason: "The saved switch settings could not be read." },
      updatedBy: row.updated_by,
      updatedAt: row.updated_at
    };
  }
  return { controls: parsed.controls, updatedBy: row.updated_by, updatedAt: row.updated_at };
}

/** @param {Env} env @param {FixApplyControls} controls @param {string} actor @param {string} [now] */
export async function saveFixApplyControls(env, controls, actor, now = new Date().toISOString()) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_apply_controls (id, controls_json, updated_by, updated_at) VALUES (1, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET controls_json = excluded.controls_json, updated_by = excluded.updated_by,
      updated_at = excluded.updated_at`
  )
    .bind(JSON.stringify(controls), actor, now)
    .run();
}

/** @param {Env} env @param {string} provider @param {string} label */
export async function pausedWriteHold(env, provider, label) {
  return fixApplyHold((await loadFixApplyControls(env)).controls, { provider, label, siteHost: "", keys: [] });
}

/** @param {Env} env @param {string} provider @param {string} label @returns {Promise<Response | null>} */
export async function pausedWriteResponse(env, provider, label) {
  const hold = await pausedWriteHold(env, provider, label);
  return hold ? jsonNoStore({ error: hold.error, code: hold.code }, hold.status) : null;
}
