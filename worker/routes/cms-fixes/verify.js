import { clampPageLimit } from "../../../shared/audit-engine.js";
import { checkUndo, rollbackFixes, verifyLive } from "../../../shared/fix-apply/engine.js";
import { customerSiteRequest, siteRedirectTarget } from "../../lib/fix-connections.js";
import { jsonNoStore } from "../../lib/http.js";
import { parseJson } from "../../lib/text.js";
import { createAuditJob, enqueueAuditJob, activeAuditJobForTarget } from "../audits.js";
import { appOrigin, unlockedReportContext, connectionForReport, cmsError } from "./common.js";
import { publicApplication, loadApplication, setQueueStatus, withRerun, finishApplication } from "./apply.js";

/** @typedef {import("./common.js").FixContext} FixContext */

/** @param {Request} request @param {Env} env @param {Record<string, string>} params */
export async function rollbackCmsFix(request, env, params) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const row = await loadApplication(env, context, params.applicationId);
  if (!row) return jsonNoStore({ error: "Change not found." }, 404);
  if (row.status === "rolled_back") return jsonNoStore({ ok: true, application: publicApplication(row) });
  const resolved = await connectionForReport(env, context, row.connection_id);
  if (resolved.response) return resolved.response;
  if (new URL(request.url).searchParams.get("check") === "1") {
    try {
      return jsonNoStore({
        ok: true,
        ...(await checkUndo(resolved.adapter, resolved.connection, parseJson(row.changes_json, []), {
          publish: Boolean(row.published)
        }))
      });
    } catch (error) {
      return cmsError(error);
    }
  }
  let result;
  try {
    result = await rollbackFixes(resolved.adapter, resolved.connection, parseJson(row.changes_json, []), {
      publish: Boolean(row.published)
    });
  } catch (error) {
    return cmsError(error);
  }
  const status = result.ok ? "rolled_back" : "partially_rolled_back";
  await finishApplication(env, row.id, status, {
    error: result.rateLimited
      ? result.error
      : result.stillLive?.length && result.stillLive[0].reason !== result.publishHeld
        ? result.stillLive[0].reason
        : result.changedSince.length
          ? `${result.changedSince.length} field(s) were edited in your CMS after we applied them, so we left those as they are.`
          : result.failed[0]?.error || "",
    result: {
      restored: result.restored.length,
      alreadyRestored: result.alreadyRestored.length,
      changedSince: result.changedSince.map(({ pageUrl, key, current }) => ({ pageUrl, key, current })),
      failed: result.failed.map(({ pageUrl, key, error }) => ({ pageUrl, key, error })),
      ...(result.stillLive && {
        stillLive: result.stillLive.map(({ pageUrl, key, reason }) => ({ pageUrl, key, reason }))
      }),
      ...(result.publishHeld && { publishHeld: result.publishHeld })
    },
    rolledBackAt: new Date().toISOString()
  });
  const restoredIssues = [...result.restored, ...result.alreadyRestored].flatMap((change) => change.issueIds || []);
  await setQueueStatus(env, context, restoredIssues, "open");
  return jsonNoStore({
    ok: result.ok,
    ...(result.rateLimited && { rateLimited: true, error: result.error }),
    ...(result.publishHeld && { publishHeld: result.publishHeld }),
    application: publicApplication(
      /** @type {import("./apply.js").ApplicationRow} rows are never deleted while their account exists */ (
        await loadApplication(env, context, row.id)
      )
    )
  });
}

/** @param {string} pageUrl */
export async function fetchLiveHtml(pageUrl) {
  const url = new URL(pageUrl);
  url.searchParams.set("sfk_verify", String(Date.now()));
  const response = await customerSiteRequest(
    url.href,
    {
      headers: {
        accept: "text/html",
        "cache-control": "no-cache",
        "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)"
      }
    },
    { followRedirects: true }
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.text()).slice(0, 2_000_000);
}

/** @param {Request} request @param {Env} env @param {Record<string, string>} params @param {ExecutionContext | null} ctx */
export async function verifyCmsFix(request, env, params, ctx) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const row = await loadApplication(env, context, params.applicationId);
  if (!row) return jsonNoStore({ error: "Change not found." }, 404);
  if (row.status !== "applied") return jsonNoStore({ error: "Only applied changes can be verified." }, 409);
  const changes = parseJson(row.changes_json, []);
  const verify = await verifyLive(fetchLiveHtml, changes, { redirectTarget: siteRedirectTarget });
  let rerunJobId = row.rerun_job_id || "";
  if (!rerunJobId) {
    const targetUrl = context.report.url || context.row.url;
    const maxPages = clampPageLimit((context.report.pageSummaries || []).length || 10);
    const job =
      (await activeAuditJobForTarget(env, context.access, targetUrl, [], [], {}, [], 0, maxPages)) ||
      (await createAuditJob(env, context.access, targetUrl, maxPages));
    if (job.status === "queued" && !job.started_at)
      await enqueueAuditJob(env, ctx, /** @type {string} a queued job has an id */ (job.id), appOrigin(request));
    rerunJobId = /** @type {string} */ (job.id);
  }
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_applications SET verify_json = ?, verified_at = ?, rerun_job_id = ?, updated_at = ? WHERE id = ?`
  )
    .bind(JSON.stringify({ ...verify, checkedAt: now }), now, rerunJobId, now, row.id)
    .run();
  const verified =
    /** @type {import("./apply.js").ApplicationRow} rows are never deleted while their account exists */ (
      await loadApplication(env, context, row.id)
    );
  const application = await withRerun(env, context, publicApplication(verified));
  return jsonNoStore({ ok: true, application });
}

const APPLYING_STALE_MINUTES = 15;

const INTERRUPTED_APPLY_MESSAGE =
  "This change was interrupted before it finished, so some edits may already be live in your CMS. Roll it back to restore the previous values, then apply it again.";

/** @param {Env} env @param {{ now?: number }} [options] */
export async function sweepInterruptedFixApplications(env, { now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE fix_applications SET status = 'partially_applied', error = ?, updated_at = ?
      WHERE rowid IN (SELECT rowid FROM fix_applications WHERE status = 'applying' AND updated_at < ? LIMIT 200)`
  )
    .bind(INTERRUPTED_APPLY_MESSAGE, at, new Date(now - APPLYING_STALE_MINUTES * 60_000).toISOString())
    .run();
  return Number(result?.meta?.changes || 0);
}
