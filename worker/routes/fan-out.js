import { fanOutPrompt, parseFanOut } from "../../shared/aeo-signals.js";
import { fanOutResult, fanOutSeeds } from "../../shared/ai-answer-readiness.js";
import { askMarket } from "../../shared/ai-visibility-market.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { cleanText } from "../../shared/text.js";
import { askEngine, configuredEngines, scrapeAnswerLive, scrapedEngine } from "../lib/ai-answer-engines.js";
import { aiVisibilityPlan } from "../lib/ai-visibility.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { runBounded } from "../lib/bounded.js";
import { json, jsonNoStore } from "../lib/http.js";
import { hasPaidFixPack } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { siteMarket } from "../lib/site-market.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "../lib/spend-budget.js";
import { parseJson } from "../lib/text.js";

/** @typedef {Extract<Awaited<ReturnType<typeof betaAccessStatus>>, { ok: true }>} SignedInAccess */
/** @typedef {ReturnType<typeof reportWithAuditRow>} AuditedReport */
/** @typedef {{ citations?: { url?: unknown }[], retrieved?: { url?: unknown }[] }} SeedAnswer */

export const FAN_OUT_REFRESH_DAYS = 7;
export const FAN_OUT_ENGINE_ORDER = ["perplexity", "gemini", "openai", "anthropic"];
const PENDING_MINUTES = 10;
const CONCURRENCY = 3;
const LOCKED_MESSAGE =
  "AI follow-up searches come with the Fix Pack and the Pro and Agency Workspace plans. Each check asks a live AI engine, so it runs for paying customers only.";

export function fanOutEngine(/** @type {Env} */ env) {
  const engines = configuredEngines(env);
  return FAN_OUT_ENGINE_ORDER.map((key) => engines.find((engine) => engine.key === key)).find(Boolean) || null;
}

function pageKey(/** @type {unknown} */ url) {
  try {
    const parsed = new URL(String(url || ""));
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return "";
  }
}

export async function fanOutMarket(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {{ url?: unknown } | undefined} */ report
) {
  let host;
  try {
    host = new URL(String(report?.url || "")).hostname;
  } catch {
    host = "";
  }
  return askMarket(await siteMarket(env, ownerEmail, host));
}

export function seedOnPage(/** @type {string} */ url, /** @type {SeedAnswer} */ answer) {
  const key = pageKey(url);
  if (!key) return "not_found";
  if ((answer.citations || []).some((item) => pageKey(item.url) === key)) return "cited";
  if ((answer.retrieved || []).some((item) => pageKey(item.url) === key)) return "read";
  return "not_found";
}

function reportIdFromPath(/** @type {string} */ rawUrl) {
  const match = new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/fan-out$/);
  return match ? decodeURIComponent(match[1]) : "";
}

async function paying(/** @type {Env} */ env, /** @type {SignedInAccess} */ access) {
  if (await hasPaidFixPack(env, access.ownerEmail, access)) return true;
  return (await aiVisibilityPlan(env, access)).included;
}

async function load(/** @type {Request} */ request, /** @type {Env} */ env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return { response: json({ error: "Report not found." }, 404) };
  return { access, reportId, report: reportWithAuditRow(parsed, row, reportId) };
}

const storedRow = async (/** @type {Env} */ env, /** @type {string} */ reportId) =>
  env.WAITLIST_DB.prepare(
    `SELECT status, result_json, created_at, updated_at FROM report_fan_outs WHERE report_id = ? LIMIT 1`
  )
    .bind(reportId)
    .first();

function view(
  /** @type {Record<string, unknown> | null | { status: string; result_json: string; created_at: string; }} */ row,
  /** @type {{ paid: boolean, enabled: boolean, now?: number }} */ { paid, enabled, now = Date.now() }
) {
  const result = row?.status === "ready" ? parseJson(row.result_json, null) : null;
  const refreshAt = row
    ? new Date(Date.parse(/** @type {string} */ (row.created_at)) + FAN_OUT_REFRESH_DAYS * 86_400_000).toISOString()
    : null;
  return {
    ok: true,
    locked: !paid,
    message: paid ? "" : LOCKED_MESSAGE,
    enabled,
    status: row?.status || "none",
    result,
    canRun:
      paid && enabled && (!row || (row.status !== "pending" && Date.parse(/** @type {string} */ (refreshAt)) <= now)),
    refreshAt
  };
}

export async function getReportFanOut(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const paid = await paying(env, loaded.access);
  const row = paid ? await storedRow(env, loaded.reportId) : null;
  return jsonNoStore(view(row, { paid, enabled: Boolean(fanOutEngine(env)) }));
}

async function claim(
  /** @type {Env} */ env,
  /** @type {string} */ reportId,
  /** @type {string} */ ownerEmail,
  /** @type {number} */ now
) {
  const iso = new Date(now).toISOString();
  const refreshCutoff = new Date(now - FAN_OUT_REFRESH_DAYS * 86_400_000).toISOString();
  const pendingCutoff = new Date(now - PENDING_MINUTES * 60_000).toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `INSERT INTO report_fan_outs (report_id, owner_email, status, created_at, updated_at) VALUES (?, ?, 'pending', ?,
      ?) ON CONFLICT(report_id) DO UPDATE SET status = 'pending', created_at = excluded.created_at, updated_at =
      excluded.updated_at WHERE (report_fan_outs.status = 'failed') OR (report_fan_outs.status = 'ready' AND
      report_fan_outs.created_at <= ?) OR (report_fan_outs.status = 'pending' AND report_fan_outs.updated_at <= ?)`
  )
    .bind(reportId, ownerEmail, iso, iso, refreshCutoff, pendingCutoff)
    .run();
  return Number(result?.meta?.changes || 0) > 0;
}

export async function runReportFanOut(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ fetcher?: typeof fetch, now?: number }} */ { fetcher, now = Date.now() } = {}
) {
  const loaded = await load(request, env);
  if (loaded.response) return loaded.response;
  const { access, reportId, report } = loaded;
  if (!(await paying(env, access))) return json({ error: LOCKED_MESSAGE, code: "PAID_FEATURE_LOCKED" }, 402);
  const engine = fanOutEngine(env);
  if (!engine) {
    return json(
      { error: "AI follow-up searches aren't switched on yet. No engine key is set.", code: "FAN_OUT_OFF" },
      503
    );
  }
  const seeds = fanOutSeeds(report);
  if (!seeds.length) return json({ error: "This report has no loaded pages to check." }, 422);
  if (!(await claim(env, reportId, access.ownerEmail, now))) {
    const row = await storedRow(env, reportId);
    return jsonNoStore(view(row, { paid: true, enabled: true, now }), 409);
  }

  const real = scrapedEngine(env, "openai");
  const market = await fanOutMarket(env, access.ownerEmail, report);
  const plan = await paidPlanKey(env, access.ownerEmail, access.accessMode, { reportId });
  const allowance = await monthlyAllowance(env, access.ownerEmail, plan, now);
  const billing = { owner: access.ownerEmail, plan, allowance };
  /** @type {NonNullable<Parameters<typeof fanOutResult>[1]>} */
  const answers = await runBounded(seeds, CONCURRENCY, async (seed) => {
    try {
      if (real) {
        const answer = await scrapeAnswerLive(env, "openai", seed.seed, fetcher, { market, ...billing });
        return { ...seed, questions: answer.fanOut || [], onPage: seedOnPage(seed.url, answer) };
      }
      const answer = await askEngine(env, engine, fanOutPrompt(seed.seed), fetcher, { market, ...billing });
      return { ...seed, questions: parseFanOut(answer.text) };
    } catch (error) {
      return {
        ...seed,
        questions: [],
        error: cleanText(/** @type {{ message?: string }} */ (error)?.message || "The engine did not answer.", 160)
      };
    }
  });
  await recordSpend(env, access.ownerEmail, "fan-out-ai-answers", allowance, now);
  const result = fanOutResult(report, answers, {
    engine: real ? "openai" : engine.key,
    method: real ? "app" : "suggested",
    model: real ? "" : engine.model,
    askedFrom: market?.country || "",
    generatedAt: new Date(now).toISOString()
  });
  const status = result.status === "ready" ? "ready" : "failed";
  await env.WAITLIST_DB.prepare(
    `UPDATE report_fan_outs SET status = ?, result_json = ?, updated_at = ? WHERE report_id = ?`
  )
    .bind(status, JSON.stringify(result), new Date(now).toISOString(), reportId)
    .run();
  if (status === "failed") {
    return jsonNoStore(
      { error: answers.find((answer) => answer.error)?.error || "The engine returned no searches. Try again later." },
      502
    );
  }
  return jsonNoStore(
    view(
      { status, result_json: JSON.stringify(result), created_at: new Date(now).toISOString() },
      { paid: true, enabled: true, now }
    )
  );
}
