/** @description Plain-language client summaries of a report: writing them with the AI writer, scheduled drafts, the agency's edits and sending the report to the client's contacts. */
import { SUMMARY_SCHEMA, cleanSummary, summaryFacts, summaryPrompt } from "../../../shared/agency-kit.js";
import { REPORT_LANGUAGES } from "../../../shared/report-language.js";
import { safeFetch } from "../../../shared/url-safety.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { hasAgencyWorkspace } from "../../lib/paid-features.js";
import { SUMMARY_ITEMS } from "../../lib/client-summary.js";
import { clientEmailState, clientScheduleFor, sendReportToClients } from "../../lib/client-send.js";
import { ownerReportRow, reportJsonForRow } from "../../lib/report-data.js";
import { checkQuotaSet, sha256Hex } from "../../lib/security.js";
import { cleanText, dayWindow, parseJson } from "../../lib/text.js";
import { body, parseJsonBody, text, z } from "../../lib/validation.js";
import { clientTranslator } from "../../../shared/client-locale.js";
import { clientLocaleFor } from "../../lib/workspace-settings.js";
import { translatorConfigured } from "../report-translation.js";
import { meteredAiFetch } from "../../lib/spend-budget.js";
import { aiPausedResponse, isAiBudgetError } from "../../lib/ai-spend-guard.js";
import { nowIso, hostVariants, agencyAccess, logWork } from "./common.js";

/** @typedef {import("../../lib/report-data.js").ReportRow} ClientReportRow The report row the client gate loaded */

const SUMMARIES_PER_DAY = 40;

const SUMMARY_TIMEOUT_MS = 90_000;

const SummaryBody = body({ language: text(4) });

const summaryLanguages = () => ({ en: "English", ...REPORT_LANGUAGES });

/** @param {Env} env
 * @param {string} reportId
 * @param {string} language */
async function storedSummary(env, reportId, language) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT status, result_json, note, published_at FROM report_client_summaries WHERE report_id = ? AND language = ?`
  )
    .bind(reportId, language)
    .first();
  const summary =
    row?.status === "ready" ? cleanSummary(parseJson(row.result_json, null), { maxItems: SUMMARY_ITEMS }) : null;
  return summary
    ? { summary, note: row?.note || "", published: Boolean(row?.published_at), publishedAt: row?.published_at || "" }
    : { summary: null, note: "", published: false, publishedAt: "" };
}

/** @param {Env} env
 * @param {string} owner
 * @param {string} host */
async function recentWork(env, owner, host) {
  if (!host) return [];
  const since = new Date(Date.now() - 35 * 86_400_000).toISOString();
  const [first, second] = hostVariants(host);
  const empty = { results: [] };
  const [notes, fixes] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT note, created_at FROM agency_work_log WHERE owner_email = ? AND host IN (?, ?) AND created_at > ?
        AND kind = 'note' ORDER BY created_at DESC LIMIT 10`
    )
      .bind(owner, first, second, since)
      .all()
      .catch(() => empty),
    env.WAITLIST_DB.prepare(
      `SELECT provider, changes_json, applied_at FROM fix_applications WHERE owner_email = ? AND site_host IN (?, ?)
        AND applied_at > ? AND rolled_back_at IS NULL ORDER BY applied_at DESC LIMIT 10`
    )
      .bind(owner, first, second, since)
      .all()
      .catch(() => empty)
  ]);
  return [
    ...notes.results.map((row) => ({ kind: "note", text: row.note, createdAt: row.created_at })),
    ...fixes.results.map((row) => {
      const count = parseJson(row.changes_json, []).length || 1;
      return {
        kind: "fix",
        text: `Applied ${count} fix${count === 1 ? "" : "es"} on ${cleanText(row.provider, 40)}`,
        createdAt: row.applied_at
      };
    })
  ]
    .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
    .slice(0, 10);
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function getClientSummary(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const unlocked = await hasAgencyWorkspace(env, access.ownerEmail, access);
  const language = new URL(request.url).searchParams.get("language") || "en";
  const row = await ownerReportRow(env, String(params.id || ""), access);
  if (!row) return json({ error: "Report not found." }, 404);
  const stored = unlocked ? await storedSummary(env, row.id, language) : null;
  return jsonNoStore({
    ok: true,
    unlocked,
    enabled: translatorConfigured(env),
    languages: summaryLanguages(),
    language,
    summary: stored?.summary || null,
    note: stored?.note || "",
    published: Boolean(stored?.published),
    publishedAt: stored?.publishedAt || "",
    recentWork: unlocked ? await recentWork(env, access.ownerEmail, /** @type {string} */ (row.target_host)) : [],
    clientEmail: unlocked
      ? clientEmailState(await clientScheduleFor(env, access.ownerEmail, row.target_host), row.id)
      : clientEmailState(null)
  });
}

const SummaryEditBody = body({
  language: text(4),
  headline: z.string().max(300).nullish(),
  wins: z.array(z.string().max(300)).max(SUMMARY_ITEMS).nullish(),
  problems: z.array(z.string().max(300)).max(SUMMARY_ITEMS).nullish(),
  nextSteps: z.array(z.string().max(300)).max(SUMMARY_ITEMS).nullish(),
  note: z.string().max(4000).nullish(),
  published: z.boolean().nullish(),
  send: z.boolean().nullish()
});

const CLIENT_SENDS_PER_DAY = 20;

/** @param {Env} env
 * @param {string} owner */
async function clientSendQuota(env, owner) {
  const day = dayWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `client-send:${day.key}:${await sha256Hex(owner)}`,
      limit: CLIENT_SENDS_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `You can email ${CLIENT_SENDS_PER_DAY} client reports by hand a day. Try again tomorrow.`
    }
  ]);
}

/** @param {Env} env
 * @param {{ owner: string, row: ClientReportRow, origin: string }} input1 */
async function sendNow(env, { owner, row, origin }) {
  const quota = await clientSendQuota(env, owner);
  if (!quota.ok) return { error: jsonNoStore({ error: quota.error }, 429) };
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || origin || "https://seofixkit.com").replace(/\/+$/, "");
  const result = await sendReportToClients(env, { owner, row, appOrigin, resend: true });
  if (result.reason === "no-recipients")
    return {
      error: jsonNoStore(
        { error: "Add client emails to this site’s scheduled check first.", code: "NO_CLIENT_EMAILS" },
        409
      )
    };
  if (result.reason === "already-sent")
    return {
      error: jsonNoStore(
        {
          error: "This report just went to your clients. You can send it again in a few minutes.",
          code: "CLIENT_REPORT_JUST_SENT"
        },
        409
      )
    };
  if (!result.sent && result.reason)
    return { error: jsonNoStore({ error: "The report email couldn’t be sent. Try again later." }, 503) };
  if (result.sent && row.target_host)
    await logWork(env, owner, row.target_host, "summary", `Report emailed to ${result.sent} client address(es)`);
  return { sent: { count: result.sent, failed: result.failed || [], summaryIncluded: result.summaryIncluded } };
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {string} origin */
export async function sendReportToClientsNow(request, env, params, origin) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const row = await ownerReportRow(env, String(params.id || ""), gate.access);
  if (!row) return json({ error: "Report not found." }, 404);
  const done = await sendNow(env, { owner: gate.owner, row, origin });
  if (done.error) return done.error;
  return jsonNoStore({ ok: true, sent: done.sent, clientEmail: clientEmailState(null) });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params
 * @param {string} origin */
export async function updateClientSummary(request, env, params, origin) {
  const gate = await agencyAccess(request, env);
  if (gate.response) return gate.response;
  const parsed = await parseJsonBody(request, SummaryEditBody);
  if (parsed.error) return json(parsed.error, 400);
  const languages = summaryLanguages();
  const language = parsed.data.language || "en";
  if (!Object.hasOwn(languages, language)) return json({ error: "Pick a supported language." }, 400);
  const row = await ownerReportRow(env, String(params.id || ""), gate.access);
  if (!row) return json({ error: "Report not found." }, 404);
  const current = await storedSummary(env, row.id, language);
  const t = clientTranslator(language);
  const labels = current.summary?.labels || {
    eyebrow: t("summary"),
    wins: t("wins"),
    problems: t("problems"),
    nextSteps: t("nextSteps")
  };
  const summary = cleanSummary(
    {
      headline: parsed.data.headline ?? current.summary?.headline,
      wins: parsed.data.wins ?? current.summary?.wins,
      problems: parsed.data.problems ?? current.summary?.problems,
      nextSteps: parsed.data.nextSteps ?? current.summary?.nextSteps,
      labels
    },
    { maxItems: SUMMARY_ITEMS }
  );
  if (!summary) return json({ error: "Write a headline first." }, 400);
  const note = String(parsed.data.note ?? current.note ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 2000);
  const published = parsed.data.published ?? current.published;
  const now = nowIso();
  const publishedAt = published ? current.publishedAt || now : null;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_client_summaries (report_id, language, owner_email, status, result_json, note, published_at,
      created_at, updated_at) VALUES (?, ?, ?, 'ready', ?, ?, ?, ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET
      status = 'ready', result_json = excluded.result_json, note = excluded.note, published_at = excluded.published_at,
      updated_at = excluded.updated_at`
  )
    .bind(row.id, language, gate.owner, JSON.stringify(summary), note || null, publishedAt, now, now)
    .run();
  if (published && !current.published && row.target_host)
    await logWork(env, gate.owner, row.target_host, "summary", `Client summary published: ${summary.headline}`);
  let sent = null;
  if (parsed.data.send && publishedAt) {
    const done = await sendNow(env, { owner: gate.owner, row, origin });
    if (done.error) return done.error;
    sent = done.sent;
  }
  return jsonNoStore({
    sent,
    clientEmail: clientEmailState(await clientScheduleFor(env, gate.owner, row.target_host), row.id),
    ok: true,
    unlocked: true,
    enabled: translatorConfigured(env),
    languages,
    language,
    summary,
    note,
    published: Boolean(publishedAt),
    publishedAt: publishedAt || "",
    recentWork: await recentWork(env, gate.owner, /** @type {string} */ (row.target_host))
  });
}

/** @param {Env} env
 * @param {{ schedule: import("../../lib/client-reports.js").ClientSchedule | null | undefined, report: (NonNullable<Parameters<typeof summaryFacts>[0]> & { id?: string }) | null | undefined, fetcher?: typeof import("../../../shared/url-safety.js").safeFetch }} input1 */
export async function draftScheduledSummary(env, { schedule, report, fetcher = safeFetch }) {
  const mode = schedule?.client_summary_mode;
  if (
    !schedule ||
    !["review", "publish"].includes(/** @type {string} */ (mode)) ||
    !report?.id ||
    !translatorConfigured(env)
  )
    return null;
  if (!(await hasAgencyWorkspace(env, schedule.owner_email))) return null;
  const locale = await clientLocaleFor(env, schedule.owner_email, schedule.target_host || "");
  const languages = summaryLanguages();
  const language = Object.hasOwn(languages, locale.language) ? locale.language : "en";
  const summary = await writeSummary(
    env,
    languages[/** @type {keyof typeof languages} */ (language)],
    summaryFacts(report),
    fetcher
  );
  const now = nowIso();
  const publishedAt = mode === "publish" ? now : null;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_client_summaries (report_id, language, owner_email, status, result_json, published_at,
      created_at, updated_at) VALUES (?, ?, ?, 'ready', ?, ?, ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET
      status = 'ready', result_json = excluded.result_json, published_at = excluded.published_at,
      updated_at = excluded.updated_at`
  )
    .bind(report.id, language, schedule.owner_email, JSON.stringify(summary), publishedAt, now, now)
    .run();
  return { summary, language, published: Boolean(publishedAt) };
}

/** @param {Env} env
 * @param {string} languageName
 * @param {ReturnType<typeof summaryFacts>} facts */
export async function writeSummary(env, languageName, facts, unmetered = safeFetch) {
  const fetcher = meteredAiFetch(env, "client-summary", unmetered);
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  const fallbacks = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
  const response = await fetcher("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      ...(fallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {})
    },
    body: JSON.stringify({
      model,
      max_tokens: 2000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SUMMARY_SCHEMA } },
      ...(fallbacks ? { fallbacks: "default" } : {}),
      messages: [{ role: "user", content: summaryPrompt(languageName, facts) }]
    }),
    signal: AbortSignal.timeout(SUMMARY_TIMEOUT_MS)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) throw new Error(`The writer answered ${response.status}.`);
  const textBlock =
    (payload.content || []).find((/** @type {{ type?: string, text?: string }} */ block) => block.type === "text")
      ?.text || "";
  const summary = cleanSummary(parseJson(textBlock, null));
  if (!summary) throw new Error("The summary came back empty.");
  return summary;
}

export function clientSummaryHandler({ fetcher = safeFetch } = {}) {
  return async (
    /** @type {Request} */ request,
    /** @type {Env} */ env,
    /** @type {Record<string, string>} */ params
  ) => {
    const gate = await agencyAccess(request, env);
    if (gate.response) return gate.response;
    const parsed = await parseJsonBody(request, SummaryBody);
    if (parsed.error) return json(parsed.error, 400);
    const languages = summaryLanguages();
    const language = parsed.data.language || "en";
    if (!Object.hasOwn(languages, language)) return json({ error: "Pick a supported language." }, 400);
    if (!translatorConfigured(env))
      return json({ error: "Summaries aren't switched on yet.", code: "SUMMARY_OFF" }, 503);
    const row = await ownerReportRow(env, String(params.id || ""), gate.access);
    const report = row ? parseJson(await reportJsonForRow(env, row), null) : null;
    if (!row || !report) return json({ error: "Report not found." }, 404);
    const day = dayWindow(new Date());
    const quota = await checkQuotaSet(env, [
      {
        bucket: `client-summary:${day.key}:${await sha256Hex(gate.owner)}`,
        limit: SUMMARIES_PER_DAY,
        windowStart: day.key,
        resetAt: day.resetAt,
        error: `You can write ${SUMMARIES_PER_DAY} summaries a day. Try again tomorrow.`
      }
    ]);
    if (!quota.ok) return json({ error: quota.error, resetAt: quota.resetAt }, 429);
    let summary;
    try {
      summary = await writeSummary(
        env,
        languages[/** @type {keyof typeof languages} */ (language)],
        summaryFacts(report),
        fetcher
      );
    } catch (error) {
      if (isAiBudgetError(error)) return aiPausedResponse();
      return json(
        {
          error: `${cleanText(/** @type {Error} */ (error)?.message || "The summary didn't finish.", 160)} Try again.`
        },
        502
      );
    }
    const now = nowIso();
    await env.WAITLIST_DB.prepare(
      `INSERT INTO report_client_summaries (report_id, language, owner_email, status, result_json, created_at,
        updated_at) VALUES (?, ?, ?, 'ready', ?, ?, ?) ON CONFLICT(report_id, language) DO UPDATE SET status = 'ready',
        result_json = excluded.result_json, published_at = NULL, updated_at = excluded.updated_at`
    )
      .bind(row.id, language, gate.owner, JSON.stringify(summary), now, now)
      .run();
    const saved = await storedSummary(env, row.id, language);
    return jsonNoStore({
      ok: true,
      unlocked: true,
      enabled: true,
      languages,
      language,
      ...saved,
      recentWork: await recentWork(env, gate.owner, /** @type {string} */ (row.target_host))
    });
  };
}

export const runClientSummary = clientSummaryHandler();
