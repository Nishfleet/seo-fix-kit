/** @description Prospect checks: queueing a pasted list of sites, auditing each one, sweeping checks that got stuck and listing the latest batch. */
import { parseProspectList, prospectNeed, rankProspects } from "../../../shared/agency-kit.js";
import { distinctFixes } from "../../../shared/fix-patterns.js";
import { resolvesToPrivateAddress } from "../../../shared/url-safety.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { hasAgencyWorkspace } from "../../lib/paid-features.js";
import { saveAuditReportWithContext } from "../../lib/report-data.js";
import { cleanText, parseJson } from "../../lib/text.js";
import { body, parseJsonBody, z } from "../../lib/validation.js";
import { auditUrl } from "../audits/engine.js";
import { auditWhenBrowserFrees, friendlyCheckError } from "../public-check.js";
import { nowIso, agencyAccess } from "./common.js";

/** @typedef {{ id: string, owner_email: string, url: string, host: string, status: string, score: number | null, critical: number | null, warnings: number | null, notices: number | null, need: number | null, top_json: string | null, report_id: string | null, error: string | null }} ProspectRow An agency_prospects row */
/** @typedef {Awaited<ReturnType<typeof auditUrl>> & { score?: number, summary?: { critical?: number, warnings?: number, notices?: number }, repairPlan?: Parameters<typeof distinctFixes>[0] }} ProspectReport */

const PROSPECTS_PER_DAY = 300;
const PROSPECT_STALE_MINUTES = 10;
const PROSPECT_GIVE_UP_MINUTES = 60;
const PROSPECT_TIMEOUT_ERROR = "This check timed out. Add the site again to retry it.";

const ProspectBody = body({ list: z.string().max(200_000).nullish() });

function prospectView(/** @type {ProspectRow} */ row) {
  return {
    id: row.id,
    url: row.url,
    host: row.host,
    status: row.status,
    score: row.score,
    critical: row.critical,
    warnings: row.warnings,
    notices: row.notices,
    need: row.need,
    top: parseJson(/** @type {string} */ (row.top_json), []),
    reportId: row.report_id || "",
    error: row.error || ""
  };
}

async function latestBatch(/** @type {Env} */ env, /** @type {string} */ owner) {
  const latest = await env.WAITLIST_DB.prepare(
    `SELECT batch_id FROM agency_prospects WHERE owner_email = ? ORDER BY created_at DESC LIMIT 1`
  )
    .bind(owner)
    .first();
  if (!latest?.batch_id) return { batchId: "", prospects: [] };
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM agency_prospects WHERE owner_email = ? AND batch_id = ? LIMIT 200`
  )
    .bind(owner, latest.batch_id)
    .all();
  return {
    batchId: latest.batch_id,
    prospects: rankProspects(
      /** @type {ProspectRow[]} @description SELECT * returns whole agency_prospects rows */ (
        /** @type {unknown} */ (rows.results)
      ).map(prospectView)
    )
  };
}

export async function listProspects(/** @type {Request} */ request, /** @type {Env} */ env) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  return jsonNoStore({ ok: true, ...(await latestBatch(env, gate.owner)) });
}

export function startProspectsHandler({ process = processProspect } = {}) {
  return async (
    /** @type {Request} */ request,
    /** @type {Env} */ env,
    /** @type {unknown} */ _params,
    /** @type {string} */ origin,
    /** @type {ExecutionContext} */ ctx
  ) => {
    const gate = await agencyAccess(request, env);
    if (gate.response) return gate.response;
    const parsed = await parseJsonBody(request, ProspectBody);
    if (parsed.error) return json(parsed.error, 400);
    const { urls, skipped, extra } = parseProspectList(parsed.data.list || "");
    if (!urls.length) return json({ error: "Paste or upload a list of websites, one per line." }, 400);
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const used = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS n FROM agency_prospects WHERE owner_email = ? AND created_at > ? AND NOT (status = 'failed'
        AND error = ?)`
    )
      .bind(gate.owner, since, PROSPECT_TIMEOUT_ERROR)
      .first();
    const room = PROSPECTS_PER_DAY - Number(used?.n || 0);
    if (room <= 0)
      return json({ error: `You can check ${PROSPECTS_PER_DAY} prospects a day. Try again tomorrow.` }, 429);
    const batchId = crypto.randomUUID();
    const now = nowIso();
    const picked = urls.slice(0, room);
    const ids = picked.map(() => crypto.randomUUID());
    await env.WAITLIST_DB.batch(
      picked.map((item, index) =>
        env.WAITLIST_DB.prepare(
          `INSERT INTO agency_prospects (id, owner_email, batch_id, url, host, status, created_at, updated_at) VALUES (?,
            ?, ?, ?, ?, 'queued', ?, ?)`
        ).bind(ids[index], gate.owner, batchId, item.url, item.host, now, now)
      )
    );
    if (env.AUDIT_QUEUE?.sendBatch) {
      await env.AUDIT_QUEUE.sendBatch(ids.map((id) => ({ body: { kind: "prospect", id, appOrigin: origin } })));
    } else {
      const running = (async () => {
        for (const id of ids) await process(env, id, { appOrigin: origin }).catch(() => {});
      })();
      if (ctx?.waitUntil) ctx.waitUntil(running);
      else await running;
    }
    return jsonNoStore(
      {
        ok: true,
        queued: picked.length,
        skipped,
        overLimit: extra + (urls.length - picked.length),
        ...(await latestBatch(env, gate.owner))
      },
      202
    );
  };
}

export const startProspects = startProspectsHandler();

export async function sweepStuckProspects(
  /** @type {Env} */ env,
  { now = Date.now(), appOrigin = "https://seofixkit.com" } = {}
) {
  const at = new Date(now).toISOString();
  const giveUp = new Date(now - PROSPECT_GIVE_UP_MINUTES * 60_000).toISOString();
  const stale = new Date(now - PROSPECT_STALE_MINUTES * 60_000).toISOString();
  const failed = await env.WAITLIST_DB.prepare(
    `UPDATE agency_prospects SET status = 'failed', error = ?, updated_at = ? WHERE status IN ('queued', 'running') AND
      created_at < ?`
  )
    .bind(PROSPECT_TIMEOUT_ERROR, at, giveUp)
    .run();
  let requeued = 0;
  if (env.AUDIT_QUEUE?.sendBatch) {
    const { results = [] } = await env.WAITLIST_DB.prepare(
      `SELECT id FROM agency_prospects WHERE status IN ('queued', 'running') AND updated_at < ? ORDER BY updated_at
        LIMIT 50`
    )
      .bind(stale)
      .all();
    const claims = results.length
      ? await env.WAITLIST_DB.batch(
          results.map((row) =>
            env.WAITLIST_DB.prepare(
              `UPDATE agency_prospects SET status = 'queued', updated_at = ? WHERE id = ? AND status IN ('queued',
                'running') AND updated_at < ?`
            ).bind(at, row.id, stale)
          )
        )
      : [];
    const ids = results.map((row) => row.id).filter((_id, index) => Number(claims[index]?.meta?.changes || 0) === 1);
    if (ids.length) {
      await env.AUDIT_QUEUE.sendBatch(ids.map((id) => ({ body: { kind: "prospect", id, appOrigin } })));
      requeued = ids.length;
    }
  }
  return { failed: Number(failed?.meta?.changes || 0), requeued };
}

export async function processProspect(
  /** @type {Env} */ env,
  /** @type {string} */ id,
  { appOrigin = "https://seofixkit.com", audit = auditUrl, isPrivate = resolvesToPrivateAddress } = {}
) {
  const stale = new Date(Date.now() - PROSPECT_STALE_MINUTES * 60_000).toISOString();
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE agency_prospects SET status = 'running', updated_at = ? WHERE id = ? AND (status = 'queued' OR (status =
      'running' AND updated_at < ?))`
  )
    .bind(nowIso(), id, stale)
    .run();
  if (Number(claimed?.meta?.changes || 0) === 0) return;
  const row = /** @type {ProspectRow | null} */ (
    await env.WAITLIST_DB.prepare(`SELECT * FROM agency_prospects WHERE id = ?`).bind(id).first()
  );
  const fail = (/** @type {string} */ error) =>
    env.WAITLIST_DB.prepare(`UPDATE agency_prospects SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`)
      .bind(cleanText(error, 200), nowIso(), id)
      .run();
  if (!row) return;
  if (!(await hasAgencyWorkspace(env, row.owner_email))) return fail("Agency Workspace is no longer active.");
  if (await isPrivate(new URL(row.url).hostname)) return fail("This site points at a private address.");
  let report;
  try {
    report = /** @type {ProspectReport} */ (
      await auditWhenBrowserFrees(() => audit(row.url, env, { maxPages: 1, appOrigin }))
    );
  } catch (error) {
    if (/** @type {{ code?: string }} */ (error)?.code === "BROWSER_BUSY") {
      await env.WAITLIST_DB.prepare(`UPDATE agency_prospects SET status = 'queued', updated_at = ? WHERE id = ?`)
        .bind(nowIso(), id)
        .run();
      throw error;
    }
    return fail(await friendlyCheckError(error, { env, where: `agency-prospect:${id}` }));
  }
  const counts = {
    score: Number(report?.score) || 0,
    critical: Number(report?.summary?.critical) || 0,
    warnings: Number(report?.summary?.warnings) || 0,
    notices: Number(report?.summary?.notices) || 0
  };
  const top = distinctFixes(report?.repairPlan || [], 3).map((item) => ({
    severity: item.severity,
    title: item.title,
    scoreGain: item.scoreGain || 0
  }));
  const saved = await saveAuditReportWithContext(
    report,
    env,
    { ownerEmail: row.owner_email, sessionHash: "", inviteId: null, accessMode: "agency-prospect" },
    appOrigin
  ).catch((error) => {
    console.error("prospect save", error);
    return null;
  });
  await env.WAITLIST_DB.prepare(
    `UPDATE agency_prospects SET status = 'done', score = ?, critical = ?, warnings = ?, notices = ?, need = ?, top_json
      = ?, report_id = ?, error = NULL, updated_at = ? WHERE id = ?`
  )
    .bind(
      counts.score,
      counts.critical,
      counts.warnings,
      counts.notices,
      prospectNeed(counts),
      JSON.stringify(top),
      saved?.id || null,
      nowIso(),
      id
    )
    .run();
}
