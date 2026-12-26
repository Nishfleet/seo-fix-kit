import {
  DEPLOY_DEBOUNCE_MS,
  DEPLOY_PROVIDERS,
  debounced,
  deployLink,
  deployProvider,
  evaluateDeploy
} from "../../shared/deploy-hooks.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { verifyNetlifySignature, verifyVercelSignature } from "../lib/deploy-hooks.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { openJson, sealJson, secretBoxConfigured } from "../lib/secret-box.js";
import { randomToken, sha256Hex } from "../lib/security.js";
import { parseJson } from "../lib/text.js";
import { runAuditSchedule, SCHEDULE_PLAN_PAUSED } from "./audits.js";
import { hasFounderAccess } from "../lib/founder-access.js";

const TOKEN_PREFIX = "sfk_deploy_";
const MAX_BODY_BYTES = 512 * 1024;
const PLAN_MESSAGE = "Deploy-triggered audits come with the Pro and Agency Workspace plans.";
const PLAN_SQL = `SELECT 1 AS included FROM offer_entitlements WHERE owner_email = ? AND offer_key IN ('proof_monitoring',
  'agency_workspace') AND status = 'active' AND revoked_at IS NULL LIMIT 1`;

/** @typedef {{ schedule_id: string, owner_email: string, target_host: string, token_hash: string, vercel_secret_sealed: string | null, netlify_secret_sealed: string | null, last_deploy_at: string | null, last_deploy_provider: string | null, last_deploy_url: string | null, last_deploy_result: string | null, last_audit_at: string | null, last_job_id: string | null, last_report_id: string | null, last_delta_json: string | null, created_at: string, updated_at: string, [column: string]: string | null }} DeployHookRow A deploy_hooks row */
/** @typedef {{ id: string, owner_email: string, target_host: string, status: string, access_mode: string | null, [column: string]: unknown }} ScheduleRow An audit_schedules row (SELECT *), read for the columns named here */
/** @typedef {{ provider: string, url: string, result: string, auditAt?: string, jobId?: string | { skipped: string } }} DeployFields jobId is whatever the audit starter returned: runAuditSchedule also returns { skipped } */

/** @param {string} scheduleId @param {string} provider */
const sealContext = (scheduleId, provider) => `deploy-hook:${scheduleId}:${provider}`;

/** @param {Env} env @param {string} ownerEmail @param {string | null | undefined} accessMode */
async function planIncluded(env, ownerEmail, accessMode) {
  if (await hasFounderAccess(env, ownerEmail, accessMode)) return true;
  if (!ownerEmail) return false;
  return Boolean(await env.WAITLIST_DB.prepare(PLAN_SQL).bind(ownerEmail).first());
}

/** @param {Request} request @param {Env} env @param {string} reportId */
async function loadSite(request, env, reportId) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, reportId, access);
  if (!row?.target_host) return { response: json({ error: "Report not found." }, 404) };
  const ownerEmail = row.owner_email || access.ownerEmail;
  const bare = row.target_host.toLowerCase().replace(/^www\./, "");
  /** @type {ScheduleRow | null} */
  const schedule = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY status = 'active' DESC,
      updated_at DESC LIMIT 1`
  )
    .bind(ownerEmail, bare, `www.${bare}`)
    .first();
  const included = await planIncluded(env, ownerEmail, schedule?.access_mode || access.accessMode);
  /** @type {DeployHookRow | null} */
  const hook = schedule
    ? await env.WAITLIST_DB.prepare(`SELECT * FROM deploy_hooks WHERE schedule_id = ? LIMIT 1`)
        .bind(schedule.id)
        .first()
    : null;
  return { access, ownerEmail, schedule, included, hook };
}

/** @param {DeployHookRow | null} hook */
function hookView(hook) {
  if (!hook) return null;
  return {
    hasSecret: { vercel: Boolean(hook.vercel_secret_sealed), netlify: Boolean(hook.netlify_secret_sealed) },
    lastDeployAt: hook.last_deploy_at || null,
    lastDeployProvider: hook.last_deploy_provider || null,
    lastDeployResult: hook.last_deploy_result || null,
    lastAuditAt: hook.last_audit_at || null,
    lastReportId: hook.last_report_id || null,
    lastDelta: parseJson(hook.last_delta_json, null)
  };
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function getDeployHook(request, env, params) {
  const site = await loadSite(request, env, params.id);
  if (site.response) return site.response;
  return jsonNoStore({
    ok: true,
    included: site.included,
    monitored: site.schedule?.status === "active",
    secretsAvailable: secretBoxConfigured(env),
    hook: site.included ? hookView(site.hook) : null
  });
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function createDeployHook(request, env, params) {
  const site = await loadSite(request, env, params.id);
  if (site.response) return site.response;
  if (!site.included) return json({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);
  if (site.schedule?.status !== "active")
    return jsonNoStore({ error: "Turn on monitoring for this site first, then add a deploy hook." }, 400);
  const token = `${TOKEN_PREFIX}${randomToken()}`;
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO deploy_hooks (schedule_id, owner_email, target_host, token_hash, created_at, updated_at) VALUES (?, ?,
      ?, ?, ?, ?) ON CONFLICT(schedule_id) DO UPDATE SET token_hash = excluded.token_hash, updated_at = excluded.updated_at`
  )
    .bind(site.schedule.id, site.ownerEmail, site.schedule.target_host, await sha256Hex(token), now, now)
    .run();
  const origin = env.SEOFIXKIT_APP_ORIGIN || new URL(request.url).origin;
  return jsonNoStore({ ok: true, url: `${origin}/api/hooks/deploy/${token}` });
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function saveDeploySecret(request, env, params) {
  const site = await loadSite(request, env, params.id);
  if (site.response) return site.response;
  if (!site.included) return json({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);
  if (!site.hook) return jsonNoStore({ error: "Create the deploy hook URL first." }, 400);
  const body = await request.json().catch(() => ({}));
  const provider = String(body?.provider || "");
  if (!(/** @type {Readonly<Record<string, string | undefined>>} */ (DEPLOY_PROVIDERS)[provider]))
    return jsonNoStore({ error: "Pick Vercel or Netlify." }, 400);
  const secret = String(body?.secret || "").trim();
  if (secret && !secretBoxConfigured(env))
    return jsonNoStore({ error: "Signing secrets are switching on soon. The secret URL works without one." }, 503);
  if (secret.length > 500) return jsonNoStore({ error: "That secret is too long." }, 400);
  const schedule = /** @type {ScheduleRow} loadSite reads a hook only for a schedule, and site.hook is set */ (
    site.schedule
  );
  const sealed = secret ? await sealJson(env, { secret }, sealContext(schedule.id, provider)) : null;
  await env.WAITLIST_DB.prepare(
    `UPDATE deploy_hooks SET ${provider}_secret_sealed = ?, updated_at = ? WHERE schedule_id = ?`
  )
    .bind(sealed, new Date().toISOString(), schedule.id)
    .run();
  return jsonNoStore({ ok: true, hook: hookView({ ...site.hook, [`${provider}_secret_sealed`]: sealed }) });
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function deleteDeployHook(request, env, params) {
  const site = await loadSite(request, env, params.id);
  if (site.response) return site.response;
  if (!site.schedule) return jsonNoStore({ ok: true, removed: 0 });
  const result = await env.WAITLIST_DB.prepare(`DELETE FROM deploy_hooks WHERE schedule_id = ? AND owner_email = ?`)
    .bind(site.schedule.id, site.ownerEmail)
    .run();
  return jsonNoStore({ ok: true, removed: result.meta?.changes || 0 });
}

/** @param {Env} env @param {DeployHookRow} hook @param {DeployFields} fields */
async function recordDeploy(env, hook, fields) {
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE deploy_hooks SET last_deploy_at = ?, last_deploy_provider = ?, last_deploy_url = ?, last_deploy_result = ?,
      last_audit_at = COALESCE(?, last_audit_at), last_job_id = COALESCE(?, last_job_id), updated_at = ? WHERE
      schedule_id = ?`
  )
    .bind(
      now,
      fields.provider,
      fields.url || null,
      fields.result,
      fields.auditAt || null,
      fields.jobId || null,
      now,
      hook.schedule_id
    )
    .run();
}

/** @param {Request} request @param {Env} env @param {{ token?: string }} params @param {{ now?: number, startAudit?: (env: Env, schedule: ScheduleRow) => Promise<string | { skipped: string } | null | undefined> }} [options] */
export async function receiveDeployHook(request, env, params, options = {}) {
  const token = String(params.token || "");
  if (!token.startsWith(TOKEN_PREFIX)) return json({ error: "Hook not found." }, 404);
  /** @type {DeployHookRow | null} */
  const hook = await env.WAITLIST_DB.prepare(`SELECT * FROM deploy_hooks WHERE token_hash = ? LIMIT 1`)
    .bind(await sha256Hex(token))
    .first();
  if (!hook) return json({ error: "Hook not found. Copy a fresh URL from your report." }, 404);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ error: "Payload too large." }, 413);
  const payload = parseJson(raw, null);
  if (!payload || typeof payload !== "object") return json({ error: "Send the deploy event as JSON." }, 400);
  const signed = ["vercel", "netlify"].filter((name) => hook[`${name}_secret_sealed`]);
  const detected = deployProvider(request.headers, payload);
  const provider = signed.length === 1 ? signed[0] : detected;
  if (!provider) return json({ ok: true, ignored: "Not a Vercel or Netlify deploy." });
  if (detected && detected !== provider) return json({ error: "Signature does not match." }, 401);
  const sealed = hook[`${provider}_secret_sealed`];
  if (sealed) {
    let secret;
    try {
      secret = (await openJson(env, sealed, sealContext(hook.schedule_id, provider))).secret;
    } catch {
      return json({ error: "Save the signing secret again." }, 401);
    }
    const valid =
      provider === "vercel"
        ? await verifyVercelSignature(raw, request.headers.get("x-vercel-signature"), secret)
        : await verifyNetlifySignature(raw, request.headers.get("x-webhook-signature"), secret);
    if (!valid) return json({ error: "Signature does not match." }, 401);
  }
  const url = deployLink(provider, payload);
  const verdict = evaluateDeploy(provider, payload, hook.target_host);
  if (verdict.ignored) {
    await recordDeploy(env, hook, { provider, url, result: verdict.ignored });
    return json({ ok: true, ignored: verdict.ignored });
  }
  /** @type {ScheduleRow | null} */
  const schedule = await env.WAITLIST_DB.prepare(`SELECT * FROM audit_schedules WHERE id = ? LIMIT 1`)
    .bind(hook.schedule_id)
    .first();
  const skip = (/** @type {string} */ result) =>
    recordDeploy(env, hook, { provider, url, result }).then(() => json({ ok: true, ignored: result }));
  if (schedule?.status !== "active") return skip("Monitoring is off for this site.");
  if (!(await planIncluded(env, schedule.owner_email, schedule.access_mode))) return skip(PLAN_MESSAGE);
  const now = options.now || Date.now();
  const debounceMessage = "Audited less than 10 minutes ago, so this deploy was skipped.";
  if (debounced(hook.last_audit_at, now)) return skip(debounceMessage);
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE deploy_hooks SET last_audit_at = ? WHERE schedule_id = ? AND (last_audit_at IS NULL OR last_audit_at <= ?)`
  )
    .bind(new Date(now).toISOString(), hook.schedule_id, new Date(now - DEPLOY_DEBOUNCE_MS).toISOString())
    .run();
  if (!claimed.meta?.changes) return skip(debounceMessage);
  const startAudit =
    options.startAudit ||
    /** @type {NonNullable<typeof options.startAudit>} the same audit_schedules row */ (
      /** @type {unknown} */ (runAuditSchedule)
    );
  const jobId = await startAudit(env, schedule);
  if (typeof jobId === "object" && jobId?.skipped === "plan") return skip(SCHEDULE_PLAN_PAUSED);
  if (typeof jobId !== "string" || !jobId) return skip("An audit is already running for this site.");
  await recordDeploy(env, hook, {
    provider,
    url,
    result: "Audit queued.",
    auditAt: new Date(now).toISOString(),
    jobId
  });
  return json({ ok: true, queued: true }, 202);
}
