import { aiFixNeedsOnBoard } from "../../shared/ai-fix-needs.js";
import { AI_FIX_KINDS, imagesNeedingAlt, pagesNeedingMeta } from "../../shared/ai-page-fixes.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { AiFixError, aiFixesConfigured, loadAiDrafts, writeAiFixes } from "../lib/ai-page-fixes.js";
import { jsonNoStore } from "../lib/http.js";
import { body, parseJsonBody, z } from "../lib/validation.js";
import { reportContext, unlockedReportContext } from "./cms-fixes.js";
import { reportFixesUnlocked } from "./fix-kit.js";
import { askReport } from "../lib/report-assistant.js";
import { schemaFromUrl } from "../lib/schema-from-url.js";
import { goldenFromReport, goldenPagesStatus, saveGoldenBaselines } from "../lib/golden-pages.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";

/** @typedef {Extract<Awaited<ReturnType<typeof import("../lib/auth.js").betaAccessStatus>>, { ok: true }> | import("../lib/auth.js").ApiAccess} FixAccess */
/** @typedef {{ response: Response } | { response?: undefined, access: FixAccess, report: Record<string, unknown>, row: import("../lib/report-data.js").ReportRow, reportId: string, siteHost: string }} FixContext What reportContext and unlockedReportContext in cms-fixes.js return */

const GenerateBody = body({
  kinds: z
    .array(z.enum(["meta", "alt"]))
    .min(1)
    .max(2)
    .optional(),
  pageUrls: z.array(z.string().max(2048)).max(40).optional(),
  source: z.enum(["golden"]).optional()
});
const SchemaFromUrlBody = body({ pageUrl: z.string().max(2048), sourceUrl: z.string().max(2048) });
const ReviewBody = body({
  ids: z.array(z.string().max(64)).min(1).max(200),
  status: z.enum(["approved", "rejected", "draft"]),
  value: z.string().max(16000).optional()
});

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function getAiFixes(request, env, params) {
  const context = /** @type {FixContext} */ (await reportContext(request, env, params.id));
  if (context.response) return context.response;
  const unlocked = await reportFixesUnlocked(env, context.access, params.id);
  const report = reportWithAuditRow(context.report, context.row, params.id);
  return jsonNoStore({
    ok: true,
    configured: aiFixesConfigured(env),
    unlocked,
    pagesNeedingMeta: pagesNeedingMeta(report).length,
    imagesNeedingAlt: imagesNeedingAlt(report).length,
    onBoard: aiFixNeedsOnBoard(report),
    drafts: unlocked ? await loadAiDrafts(env, context.access.ownerEmail, params.id) : [],
    pages: unlocked
      ? (report.pages || [])
          .filter((/** @type {{ ok?: boolean }} */ page) => page.ok !== false)
          .map((/** @type {{ finalUrl?: string, url?: string }} */ page) => page.finalUrl || page.url)
          .filter(Boolean)
          .slice(0, 200)
      : []
  });
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function generateAiFixes(request, env, params) {
  const context = /** @type {FixContext} */ (await unlockedReportContext(request, env, params.id));
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, GenerateBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  let result;
  try {
    result = await writeAiFixes(env, {
      ownerEmail: context.access.ownerEmail,
      accessMode: context.access.accessMode,
      report: reportWithAuditRow(context.report, context.row, params.id),
      kinds: parsed.data.kinds || ["meta", "alt"],
      pageUrls: parsed.data.pageUrls || []
    });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof AiFixError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The AI writer didn't answer. Try again." }, 502);
  }
  const now = new Date().toISOString();
  const statements = result.drafts
    .filter((draft) => AI_FIX_KINDS.includes(draft.kind))
    .map((draft) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO ai_fix_drafts (id, owner_email, report_id, page_url, kind, target, before_value, value, status,
          created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
          ON CONFLICT (owner_email, report_id, page_url, kind, target) DO UPDATE SET before_value = excluded.before_value,
          value = excluded.value, status = 'draft', updated_at = excluded.updated_at
          WHERE ai_fix_drafts.status <> 'approved'`
      ).bind(
        crypto.randomUUID(),
        context.access.ownerEmail,
        params.id,
        draft.pageUrl,
        draft.kind,
        draft.target || "",
        draft.before ?? null,
        draft.value,
        now,
        now
      )
    );
  if (statements.length) await env.WAITLIST_DB.batch(statements);
  const baselines =
    parsed.data.source === "golden" && result.drafts.length
      ? await saveGoldenBaselines(env, {
          ownerEmail: context.access.ownerEmail,
          siteHost: context.siteHost,
          reportId: params.id,
          report: context.report,
          pageUrls: [...new Set(result.drafts.map((draft) => draft.pageUrl))]
        })
      : 0;
  return jsonNoStore({
    ok: true,
    written: result.drafts.length,
    baselines,
    skipped: result.skipped,
    stoppedForAllowance: result.stoppedForAllowance,
    drafts: await loadAiDrafts(env, context.access.ownerEmail, params.id)
  });
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function reviewAiFixes(request, env, params) {
  const context = /** @type {FixContext} */ (await unlockedReportContext(request, env, params.id));
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, ReviewBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { ids, status, value } = parsed.data;
  if (value !== undefined && ids.length !== 1) return jsonNoStore({ error: "Edit one draft at a time." }, 400);
  if (value !== undefined && !value.trim()) return jsonNoStore({ error: "The text is empty." }, 400);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch(
    ids.map((id) =>
      env.WAITLIST_DB.prepare(
        `UPDATE ai_fix_drafts SET status = ?, value = COALESCE(?, value), updated_at = ?
          WHERE id = ? AND report_id = ? AND owner_email = ?`
      ).bind(status, value === undefined ? null : value.trim(), now, id, params.id, context.access.ownerEmail)
    )
  );
  return jsonNoStore({ ok: true, drafts: await loadAiDrafts(env, context.access.ownerEmail, params.id) });
}

const AskBody = body({
  question: z.string().trim().min(3).max(500),
  history: z
    .array(z.object({ question: z.string().max(500), answer: z.string().max(4000) }))
    .max(6)
    .optional()
});

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function askReportAssistant(request, env, params) {
  const context = /** @type {FixContext} */ (await unlockedReportContext(request, env, params.id));
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, AskBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  try {
    const answer = await askReport(env, {
      ownerEmail: context.access.ownerEmail,
      accessMode: context.access.accessMode,
      report: reportWithAuditRow(context.report, context.row, params.id),
      question: parsed.data.question,
      history: parsed.data.history || []
    });
    return jsonNoStore({ ok: true, ...answer });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof AiFixError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The assistant didn't answer. Try again." }, 502);
  }
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function startSchemaFromUrl(request, env, params) {
  const context = /** @type {FixContext} */ (await unlockedReportContext(request, env, params.id));
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, SchemaFromUrlBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const report = reportWithAuditRow(context.report, context.row, params.id);
  const page = (report.pages || []).find(
    (/** @type {{ finalUrl?: string, url?: string }} */ item) => (item.finalUrl || item.url) === parsed.data.pageUrl
  );
  if (!page) return jsonNoStore({ error: "Pick a page from this report." }, 400);
  let sourceUrl;
  try {
    sourceUrl = new URL(parsed.data.sourceUrl.trim());
    if (!/^https?:$/.test(sourceUrl.protocol)) throw new Error("bad protocol");
  } catch {
    return jsonNoStore({ error: "Enter the full address of a public page, starting with https://." }, 400);
  }
  let result;
  try {
    result = await schemaFromUrl(env, {
      ownerEmail: context.access.ownerEmail,
      accessMode: context.access.accessMode,
      report,
      pageUrl: parsed.data.pageUrl,
      sourceUrl: sourceUrl.href
    });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof AiFixError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The AI writer didn't answer. Try again." }, 502);
  }
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO ai_fix_drafts (id, owner_email, report_id, page_url, kind, target, before_value, value, status,
      created_at, updated_at) VALUES (?, ?, ?, ?, 'schema', '', NULL, ?, 'draft', ?, ?)
      ON CONFLICT (owner_email, report_id, page_url, kind, target) DO UPDATE SET value = excluded.value,
      status = 'draft', updated_at = excluded.updated_at`
  )
    .bind(crypto.randomUUID(), context.access.ownerEmail, params.id, parsed.data.pageUrl, result.value, now, now)
    .run();
  return jsonNoStore({
    ok: true,
    types: result.types,
    problems: result.problems,
    leftOut: result.leftOut,
    drafts: await loadAiDrafts(env, context.access.ownerEmail, params.id)
  });
}

/** @param {Request} request @param {Env} env @param {{ id: string }} params */
export async function getGoldenPages(request, env, params) {
  const context = /** @type {FixContext} */ (await reportContext(request, env, params.id));
  if (context.response) return context.response;
  const unlocked = await reportFixesUnlocked(env, context.access, params.id);
  const golden = goldenFromReport(context.report);
  if (!unlocked)
    return jsonNoStore({
      ok: true,
      unlocked,
      ready: Boolean(golden),
      count: golden?.pages.length || 0,
      missedClicks: (golden?.pages || []).reduce(
        (/** @type {number} */ sum, /** @type {{ missedClicks: number }} */ page) => sum + page.missedClicks,
        0
      )
    });
  const status = await goldenPagesStatus(env, { ownerEmail: context.access.ownerEmail, siteHost: context.siteHost });
  return jsonNoStore({ ok: true, unlocked, ready: Boolean(golden), golden, ...status });
}
