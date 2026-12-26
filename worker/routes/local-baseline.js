import { baselineFromReport, compareBaseline } from "../../shared/local-baseline.js";
import { jsonNoStore } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { parseJson } from "../lib/text.js";
import { ownedLocalReport } from "./local-report.js";

const LOCKED = "Saving a local baseline comes with a paid plan.";

async function loadSite(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await ownedLocalReport(request, env);
  if (loaded.response) return loaded;
  return {
    ...loaded,
    site: loaded.host.replace(/^www\./, ""),
    allowed: await hasAnyPaidPlan(env, loaded.ownerEmail, loaded.access)
  };
}

async function readBaseline(/** @type {Env} */ env, /** @type {string} */ ownerEmail, /** @type {string} */ site) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT baseline_json FROM local_baselines WHERE owner_email = ? AND site = ? LIMIT 1`
  )
    .bind(ownerEmail, site)
    .first();
  return parseJson(row?.baseline_json, null);
}

export async function getLocalBaseline(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ ok: true, locked: true });
  const baseline = await readBaseline(env, loaded.ownerEmail, loaded.site);
  return jsonNoStore({
    ok: true,
    site: loaded.site,
    canSave: Boolean(baselineFromReport(loaded.report)),
    baseline,
    comparison: baseline ? compareBaseline(baseline, loaded.report) : null
  });
}

export async function saveLocalBaseline(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await loadSite(request, env);
  if (loaded.response) return loaded.response;
  if (!loaded.allowed) return jsonNoStore({ error: LOCKED, code: "PAID_FEATURE_LOCKED" }, 402);
  const baseline = baselineFromReport(loaded.report);
  if (!baseline)
    return jsonNoStore(
      { error: "This report has no Business Profile, Search Console, map grid or AI answer numbers to save yet." },
      409
    );
  await env.WAITLIST_DB.prepare(
    `INSERT INTO local_baselines (owner_email, site, saved_at, report_id, baseline_json) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(owner_email, site) DO UPDATE SET saved_at = excluded.saved_at, report_id = excluded.report_id,
     baseline_json = excluded.baseline_json`
  )
    .bind(loaded.ownerEmail, loaded.site, baseline.savedAt, String(loaded.report.id || ""), JSON.stringify(baseline))
    .run();
  return jsonNoStore({
    ok: true,
    site: loaded.site,
    canSave: true,
    baseline,
    comparison: compareBaseline(baseline, loaded.report)
  });
}
