import { clearConnectionBroken, markConnectionBroken } from "./connection-alerts.js";
import { comparableHost } from "../../shared/fix-apply/ops.js";
import { normalizeTemplates, templateOps } from "../../shared/meta-templates.js";
import { adapterFor, loadConnection } from "./fix-connections.js";
import { latestReportForHost } from "./report-store.js";
import { parseJson } from "./text.js";

const WEEK_MS = 6.5 * 86_400_000;
const AUTO_SETS_PER_RUN = 20;
const AUTO_OPS = 100;
const AUTO_OPS_PER_TICK = 300;

/** @typedef {{ owner_email: string, site_host: string, report_id: string, templates_json: string, shop: string, brand: string, auto_apply: number, connection_id: string, last_auto_run_at: string | null, last_auto_result_json: string | null, created_at: string, updated_at: string }} TemplateSetRow A meta_template_sets row */
/** @typedef {{ unlocked: typeof import("../routes/fix-kit.js").reportFixesUnlocked, apply: typeof import("../routes/cms-fixes.js").recordedApply }} TemplateRunHooks */
/** @typedef {{ status: string, error?: string, reason?: string, connectionGone?: boolean, changed?: number, applicationId?: string | null, reportId?: unknown }} TemplateRunOutcome */

/** @param {TemplateSetRow | null | undefined} row */
export function publicTemplateSet(row) {
  return {
    templates: normalizeTemplates(parseJson(row?.templates_json, [])),
    shop: row?.shop || "",
    brand: row?.brand || "",
    autoApply: Boolean(row?.auto_apply),
    connectionId: row?.connection_id || "",
    lastAutoRunAt: row?.last_auto_run_at || "",
    lastAutoResult: parseJson(row?.last_auto_result_json, null)
  };
}

/** @param {Env} env @param {string} ownerEmail @param {string} siteHost @returns {Promise<TemplateSetRow | null>} */
export async function loadTemplateSet(env, ownerEmail, siteHost) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM meta_template_sets WHERE owner_email = ? AND site_host = ? LIMIT 1`)
    .bind(ownerEmail, siteHost)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {string} siteHost @param {object} report */
export async function templateOpsFor(env, ownerEmail, siteHost, report) {
  const row = await loadTemplateSet(env, ownerEmail, siteHost);
  if (!row) return [];
  const set = publicTemplateSet(row);
  return templateOps(report, set.templates, set).ops;
}

/** @param {Env} env
 * @param {{ ownerEmail: string, siteHost: string, reportId: string, templates: unknown[], shop: string, brand: string, autoApply: boolean, connectionId: string }} set */
export async function saveTemplateSet(
  env,
  { ownerEmail, siteHost, reportId, templates, shop, brand, autoApply, connectionId }
) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO meta_template_sets (owner_email, site_host, report_id, templates_json, shop, brand, auto_apply,
      connection_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_email, site_host) DO UPDATE SET report_id = excluded.report_id,
      templates_json = excluded.templates_json, shop = excluded.shop, brand = excluded.brand,
      auto_apply = excluded.auto_apply, connection_id = excluded.connection_id, updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      siteHost,
      reportId,
      JSON.stringify(normalizeTemplates(templates)),
      shop,
      brand,
      autoApply ? 1 : 0,
      connectionId,
      now,
      now
    )
    .run();
  return loadTemplateSet(env, ownerEmail, siteHost);
}

/** @param {Env} env @param {{ now?: number } & Partial<TemplateRunHooks>} [options] */
export async function runMetaTemplates(env, { now = Date.now(), unlocked, apply } = {}) {
  const cutoff = new Date(now - WEEK_MS).toISOString();
  /** @type {D1Result<TemplateSetRow>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM meta_template_sets WHERE auto_apply = 1 AND connection_id != ''
      AND (last_auto_run_at IS NULL OR last_auto_run_at < ?) ORDER BY last_auto_run_at LIMIT ?`
  )
    .bind(cutoff, AUTO_SETS_PER_RUN)
    .all();
  /** @type {(TemplateRunOutcome & { siteHost: string })[]} */
  const outcomes = [];
  let opsLeft = AUTO_OPS_PER_TICK;
  for (const row of rows.results || []) {
    if (opsLeft <= 0) break;
    const claimed = await env.WAITLIST_DB.prepare(
      `UPDATE meta_template_sets SET last_auto_run_at = ? WHERE owner_email = ? AND site_host = ?
        AND (last_auto_run_at IS NULL OR last_auto_run_at < ?)`
    )
      .bind(new Date(now).toISOString(), row.owner_email, row.site_host, cutoff)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    const budget = { maxOps: Math.min(AUTO_OPS, opsLeft), used: 0 };
    /** @type {TemplateRunOutcome} */
    const outcome = await runOne(env, row, {
      unlocked: /** @type {TemplateRunHooks["unlocked"]} the scheduler passes both hooks */ (unlocked),
      apply: /** @type {TemplateRunHooks["apply"]} */ (apply),
      budget
    }).catch((error) => ({
      status: "failed",
      error: String(error?.message || error).slice(0, 300)
    }));
    opsLeft -= budget.used;
    await env.WAITLIST_DB.prepare(
      `UPDATE meta_template_sets SET last_auto_run_at = ?, last_auto_result_json = ? WHERE owner_email = ? AND site_host = ?`
    )
      .bind(new Date(now).toISOString(), JSON.stringify(outcome), row.owner_email, row.site_host)
      .run();
    if (outcome.status === "applied")
      await clearConnectionBroken(env, row.owner_email, "meta-templates", row.site_host);
    else if (outcome.status === "failed" || outcome.connectionGone)
      await markConnectionBroken(env, row.owner_email, "meta-templates", row.site_host, {
        label: row.site_host,
        site: row.site_host,
        reason: outcome.error || outcome.reason || ""
      });
    outcomes.push({ siteHost: row.site_host, ...outcome });
  }
  return outcomes;
}

/** @param {Env} env @param {TemplateSetRow} row @param {TemplateRunHooks & { budget?: { maxOps: number, used: number } }} hooks @returns {Promise<TemplateRunOutcome>} */
async function runOne(env, row, { unlocked, apply, budget = { maxOps: AUTO_OPS, used: 0 } }) {
  const latest = await latestReportForHost(env, row.owner_email, row.site_host);
  if (!latest) return { status: "skipped", reason: "No audit of this site yet." };
  const access = { ownerEmail: row.owner_email, accessMode: "" };
  if (!(await unlocked(env, access, /** @type {string} a saved report has an id */ (latest.id))))
    return { status: "skipped", reason: "The Fix Pack or plan that covers this site has ended." };
  const connection = await loadConnection(env, row.owner_email, row.connection_id);
  if (!connection || comparableHost(connection.siteHost) !== row.site_host)
    return {
      status: "skipped",
      connectionGone: true,
      reason: "The CMS connection was removed. Connect it again to keep templates running."
    };
  const adapter = adapterFor(connection.provider, env);
  const set = publicTemplateSet(row);
  const ops = templateOps(latest.report, set.templates, set).ops.slice(0, budget.maxOps);
  budget.used = ops.length;
  if (!ops.length) return { status: "applied", changed: 0, reportId: latest.id };
  const { result, applicationId } = await apply(
    env,
    /** @type {Parameters<TemplateRunHooks["apply"]>[1]} recordedApply reads a missing expectedBefore as undefined */ ({
      ownerEmail: row.owner_email,
      reportId: latest.id,
      connection,
      adapter,
      ops,
      publish: true
    })
  );
  if (!result.ok) return { status: "failed", error: String(result.error || "").slice(0, 300), reportId: latest.id };
  return {
    status: "applied",
    changed: result.noop
      ? 0
      : /** @type {unknown[]} an applied result that is not a noop lists its changes */ (result.changes).length,
    applicationId: result.noop ? "" : applicationId,
    reportId: latest.id
  };
}
