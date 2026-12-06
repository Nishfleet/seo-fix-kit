import { clearConnectionBroken, markConnectionBroken } from "./connection-alerts.js";
import { comparableHost } from "../../shared/fix-apply/ops.js";
import { normalizeTemplates, templateOps } from "../../shared/meta-templates.js";
import { adapterFor, loadConnection } from "./fix-connections.js";
import { parseJson } from "./text.js";

const WEEK_MS = 6.5 * 86_400_000;
const AUTO_SETS_PER_RUN = 20;
const AUTO_OPS = 100;
const AUTO_OPS_PER_TICK = 300;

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

export async function loadTemplateSet(env, ownerEmail, siteHost) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM meta_template_sets WHERE owner_email = ? AND site_host = ? LIMIT 1`)
    .bind(ownerEmail, siteHost)
    .first();
}

export async function templateOpsFor(env, ownerEmail, siteHost, report) {
  const row = await loadTemplateSet(env, ownerEmail, siteHost);
  if (!row) return [];
  const set = publicTemplateSet(row);
  return templateOps(report, set.templates, set).ops;
}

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

async function latestReport(env, ownerEmail, siteHost) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?)
      ORDER BY created_at DESC LIMIT 1`
  )
    .bind(ownerEmail, siteHost, `www.${siteHost}`)
    .first();
  const report = row ? parseJson(row.report_json, null) : null;
  return report ? { id: row.id, report } : null;
}

export async function runMetaTemplates(env, { now = Date.now(), unlocked, apply } = {}) {
  const cutoff = new Date(now - WEEK_MS).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM meta_template_sets WHERE auto_apply = 1 AND connection_id != ''
      AND (last_auto_run_at IS NULL OR last_auto_run_at < ?) ORDER BY last_auto_run_at LIMIT ?`
  )
    .bind(cutoff, AUTO_SETS_PER_RUN)
    .all();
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
    const outcome = await runOne(env, row, { unlocked, apply, budget }).catch((error) => ({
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
        reason: outcome.error || outcome.reason || ""
      });
    outcomes.push({ siteHost: row.site_host, ...outcome });
  }
  return outcomes;
}

async function runOne(env, row, { unlocked, apply, budget = { maxOps: AUTO_OPS, used: 0 } }) {
  const latest = await latestReport(env, row.owner_email, row.site_host);
  if (!latest) return { status: "skipped", reason: "No audit of this site yet." };
  const access = { ownerEmail: row.owner_email, accessMode: "" };
  if (!(await unlocked(env, access, latest.id)) && !(await unlocked(env, access, row.report_id)))
    return { status: "skipped", reason: "The Fix Pack or plan that covers this site has ended." };
  const connection = await loadConnection(env, row.owner_email, row.connection_id);
  if (!connection || comparableHost(connection.siteHost) !== row.site_host)
    return {
      status: "skipped",
      connectionGone: true,
      reason: "The CMS connection was removed. Connect it again to keep templates running."
    };
  const adapter = adapterFor(connection.provider);
  const set = publicTemplateSet(row);
  const ops = templateOps(latest.report, set.templates, set).ops.slice(0, budget.maxOps);
  budget.used = ops.length;
  if (!ops.length) return { status: "applied", changed: 0, reportId: latest.id };
  const { result, applicationId } = await apply(env, {
    ownerEmail: row.owner_email,
    reportId: latest.id,
    connection,
    adapter,
    ops,
    publish: true
  });
  if (!result.ok) return { status: "failed", error: String(result.error || "").slice(0, 300), reportId: latest.id };
  return {
    status: "applied",
    changed: result.noop ? 0 : result.changes.length,
    applicationId: result.noop ? "" : applicationId,
    reportId: latest.id
  };
}
