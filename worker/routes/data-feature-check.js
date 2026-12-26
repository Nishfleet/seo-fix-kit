import { safeFetch } from "../../shared/url-safety.js";
import { askEngine, configuredEngines, engineName } from "../lib/ai-answer-engines.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { dataForSeoOn } from "../lib/rank-tracking.js";
import { checkQuotaSet } from "../lib/security.js";
import { dayWindow } from "../lib/text.js";

const API = "https://api.dataforseo.com/v3";
const KEYWORD = "seo audit tool";
const TARGET = "wikipedia.org";
const US = { location_code: 2840, language_code: "en" };
const TIMEOUT_MS = 60_000;
const PROMPT = "Which tools can check a website for technical SEO problems? Name three.";
export const DATA_CHECK_PER_DAY = 5;

/** @description One small live call per DataForSEO product the app uses, so a wrong key, an empty balance or an API
 * the account can't use shows up before a customer finds it. Each costs a few cents at most. */
export const DATAFORSEO_CHECKS = Object.freeze([
  { key: "account", label: "DataForSEO account and balance", get: "/appendix/user_data" },
  {
    key: "serp",
    label: "Rank tracking: Google results",
    path: "/serp/google/organic/live/advanced",
    task: { keyword: KEYWORD, ...US, depth: 10, resolve_poisoned_results: false }
  },
  {
    key: "volumes",
    label: "Keyword volumes: Google Ads",
    path: "/keywords_data/google_ads/search_volume/live",
    task: { keywords: [KEYWORD], ...US }
  },
  {
    key: "labs",
    label: "Keyword research: DataForSEO Labs",
    path: "/dataforseo_labs/google/keyword_overview/live",
    task: { keywords: [KEYWORD], ...US }
  },
  {
    key: "backlinks",
    label: "Backlinks summary",
    path: "/backlinks/summary/live",
    task: { target: TARGET, include_subdomains: true }
  },
  {
    key: "ai_volume",
    label: "AI search volume",
    path: "/ai_optimization/ai_keyword_data/keywords_search_volume/live",
    task: { keywords: [KEYWORD], ...US }
  }
]);

const round = (/** @type {unknown} */ value) => Number((Number(value) || 0).toFixed(4));

function dataForSeoAuth(/** @type {Env} */ env) {
  return `Basic ${btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`)}`;
}

/** @param {{ items?: unknown, items_count?: number } | null | undefined} result */
function countOf(result) {
  if (!result) return 0;
  if (Array.isArray(result.items)) return result.items.length;
  if (Number.isFinite(result.items_count)) return /** @type {number} */ (result.items_count);
  return 1;
}

/** @param {any} env @param {typeof DATAFORSEO_CHECKS[number]} check @param {typeof safeFetch} fetcher */
async function runDataForSeoCheck(env, check, fetcher) {
  const started = Date.now();
  const base = { key: check.key, label: check.label };
  try {
    const response = await fetcher(`${API}${check.get || check.path}`, {
      method: check.get ? "GET" : "POST",
      headers: { authorization: dataForSeoAuth(env), "content-type": "application/json" },
      ...(check.get ? {} : { body: JSON.stringify([check.task]) }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const payload = await response.json().catch(() => null);
    const task = payload?.tasks?.[0];
    const status = Number(task?.status_code || payload?.status_code);
    const ms = Date.now() - started;
    const usd = round(task?.cost ?? payload?.cost);
    if (!response.ok || status !== 20000) {
      const message = String(task?.status_message || payload?.status_message || `HTTP ${response.status}`);
      return { ...base, ok: false, detail: `${status || response.status}: ${message}`.slice(0, 300), usd, ms };
    }
    const result = task?.result?.[0];
    if (check.key === "account") {
      const balance = Number(result?.money?.balance);
      return {
        ...base,
        ok: true,
        detail: Number.isFinite(balance) ? `Balance $${balance.toFixed(2)}` : "Signed in",
        usd: 0,
        ms
      };
    }
    const rows = countOf(result);
    return { ...base, ok: rows > 0, detail: rows ? `${rows} row(s)` : "Answered with no data", usd, ms };
  } catch (error) {
    return {
      ...base,
      ok: false,
      detail: String(/** @type {{ message?: string }} */ (error)?.message || error).slice(0, 300),
      usd: 0,
      ms: Date.now() - started
    };
  }
}

/** @param {any} env @param {{ key: string, model: string }} engine @param {typeof safeFetch} fetcher */
async function runEngineCheck(env, engine, fetcher) {
  const started = Date.now();
  const base = { key: `engine:${engine.key}`, label: `AI engine: ${engineName(engine.key)}` };
  try {
    const answer = await askEngine(env, engine, PROMPT, fetcher);
    const text = String(answer?.text || "");
    const cited = Array.isArray(answer?.citations) ? answer.citations.length : 0;
    return {
      ...base,
      ok: text.length > 0,
      detail: text ? `${text.length} characters, ${cited} citation(s)` : "Answered with no text",
      usd: null,
      ms: Date.now() - started
    };
  } catch (error) {
    return {
      ...base,
      ok: false,
      detail: String(/** @type {{ message?: string }} */ (error)?.message || error).slice(0, 300),
      usd: null,
      ms: Date.now() - started
    };
  }
}

/** @param {any} env @param {typeof safeFetch} [fetcher] */
export async function runDataFeatureChecks(env, fetcher = safeFetch) {
  const engines = configuredEngines(env, { withOptIn: true });
  const dataForSeo = dataForSeoOn(env);
  const checks = await Promise.all([
    ...(dataForSeo ? DATAFORSEO_CHECKS.map((check) => runDataForSeoCheck(env, check, fetcher)) : []),
    ...engines.map((engine) => runEngineCheck(env, engine, fetcher))
  ]);
  const skipped = dataForSeo
    ? []
    : [
        {
          key: "dataforseo",
          label: "DataForSEO",
          ok: false,
          detail: "Not set: DATAFORSEO_LOGIN and DATAFORSEO_PASSWORD",
          usd: 0,
          ms: 0
        }
      ];
  const all = [...skipped, ...checks];
  return {
    checks: all,
    passed: all.filter((check) => check.ok).length,
    failed: all.filter((check) => !check.ok).length,
    dataForSeoUsd: round(checks.reduce((sum, check) => sum + (Number(check.usd) || 0), 0))
  };
}

export async function dataFeatureCheckAdmin(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  fetcher = safeFetch
) {
  const admin = await adminAccessStatus(request, env, "data-feature-check");
  if (!admin.ok) return adminDeniedJson(admin);
  const day = dayWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `admin-data-feature-check:${day.key}`,
      limit: DATA_CHECK_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: `The live data check runs at most ${DATA_CHECK_PER_DAY} times a day. Try again tomorrow.`
    }
  ]);
  if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  const result = await runDataFeatureChecks(env, fetcher);
  await logAdminAction(
    request,
    env,
    "data-feature-check",
    true,
    admin.actorEmail,
    `${result.passed} passed, ${result.failed} failed, DataForSEO $${result.dataForSeoUsd.toFixed(4)}`
  );
  return jsonNoStore({ ok: true, ...result });
}
