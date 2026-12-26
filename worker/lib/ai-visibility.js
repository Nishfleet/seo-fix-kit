import { promptTagOverrides } from "../../shared/ai-prompt-tags.js";
import {
  AI_VISIBILITY_LIMITS,
  aiVisibilityRecommendations,
  analyzeAnswer,
  citationHost,
  enginesForSite,
  summarizeRun
} from "../../shared/ai-visibility.js";
import {
  DAILY_ANSWER_CAP,
  DAILY_QUIET_HOURS,
  RUN_ANSWER_CAP,
  answerDepth,
  askedPrompt,
  buildRunItems,
  dailyRunItems,
  combinedFacts,
  dailyTopFor,
  judgePrompt,
  latestSamples,
  lostCitations,
  sentimentDrop,
  visibilityDrop,
  areaAlertVisibility,
  visibilityAlertNeeded,
  lostOverviewCitations,
  parseJudgeReply,
  parseWinBack,
  planItem,
  promptVariants,
  repeatLimit,
  WIN_BACK_LIMIT,
  winBackPrompt,
  withWinBacks,
  forumReplyPrompt,
  parseForumReply,
  DEPTH_LIMITS,
  probeEnginesOff
} from "../../shared/ai-visibility-depth.js";
import {
  AI_MODE_ENGINE,
  areaBreakdown,
  areaDrops,
  citedDirectories,
  sitePrompts
} from "../../shared/ai-visibility-local.js";
import { lookalikeDomains } from "../../shared/ai-lookalikes.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { productList, productMentions, productSummary } from "../../shared/ai-product-mentions.js";
import {
  CODING_AGENT_ENGINES,
  CODING_AGENT_LIMITS,
  CODING_AGENT_SYSTEM,
  agentPick,
  codingAgentSummary
} from "../../shared/coding-agent-visibility.js";
import { prepareCodingAgent } from "./coding-agent.js";
import { storeProducts } from "../../shared/store-markup.js";
import { googleAiExclusion } from "../../shared/google-ai-exclusion.js";
import { cleanText } from "../../shared/text.js";
import { logServerError } from "./server-errors.js";
import {
  QUEUED_ANSWER_COST_USD,
  askEngine,
  askJudge,
  collectAnswerTask,
  configuredEngines,
  enginesOff,
  judgeEngine,
  answerUnitCosts,
  postAnswerTask,
  recentAnswerCosts,
  refreshEngineHealth,
  scrapedEngine,
  engineFailureText,
  storedEngineFailure
} from "./ai-answer-engines.js";
import {
  checkCitedSources,
  checkListPages,
  sendAreaAlerts,
  sendCitationAlerts,
  sendSentimentAlerts,
  sendVisibilityAlerts
} from "./ai-visibility-alerts.js";
import { citedSourceDomains } from "../../shared/cited-source-value.js";
import { runBounded } from "./bounded.js";
import { hydrateReportRow } from "./report-data.js";
import {
  monthlyAllowance,
  notePausedOnce,
  paidPlanKey,
  recordSpend,
  refundSpend,
  scheduledAiPause
} from "./spend-budget.js";
import { TRIAL_AI_VISIBILITY_SITES, proTrialEndsAt } from "./pro-trial.js";
import { parseJson } from "./text.js";
import { siteMarket } from "./site-market.js";
import { askMarket, sameMarket } from "../../shared/ai-visibility-market.js";
import { autoTrackFollowUps, saveFollowUps } from "./ai-follow-ups.js";
import { safeFetch } from "../../shared/url-safety.js";
import { founderOwnersSql, trustedAccessMode } from "./founder-access.js";
import { nextMonthStart, nextUtcMidnight } from "../../shared/spend-budget.js";

export const AI_VISIBILITY_OFFERS = Object.freeze({ proof_monitoring: 3, agency_workspace: 25 });
const FOUNDER_SITE_LIMIT = 25;
const STARTS_PER_TICK = 10;
const CLAIM_SIZE = 8;
const SAMPLES_PER_TICK = 64;
const SAMPLE_CONCURRENCY = 6;
const LOST_CLAIM_MINUTES = 30;
const SAMPLE_RETENTION_DAYS = 180;
const DAY_MS = 86_400_000;
const SAMPLE_WINDOW_MS = 180_000;
const TICK_BUDGET_MS = 8 * 60_000;
const RUN_GIVE_UP_HOURS = 20;

const OFFER_LIST = Object.keys(AI_VISIBILITY_OFFERS)
  .map((key) => `'${key}'`)
  .join(", ");

/** @typedef {{
 *   id: string, owner_email: string, access_mode: string, target_host: string, brand_json: string,
 *   competitors_json: string, prompts_json: string, personas_json: string, places_json: string, facts: string,
 *   auto_facts: string, repeats: number, daily_top: number, daily_next_at: string | null, engines_json: string | null,
 *   local_json: string | null, coding_agent_json: string | null, follow_up_auto: number, status: string,
 *   cadence_days: number, next_run_at: string, last_run_id: string | null, created_at: string, updated_at: string
 * }} VisibilitySiteRow a row of ai_visibility_sites */
/** @typedef {ReturnType<typeof siteFromRow>} VisibilitySite */
/** @typedef {{
 *   id: string, site_id: string, owner_email: string, status: string, plan_json: string, total: number,
 *   cursor: number, summary_json: string | null, started_at: string, claimed_at: string | null,
 *   finished_at: string | null, kind: string
 * }} VisibilityRunRow a row of ai_visibility_runs */
/** @typedef {Pick<VisibilityRunRow, "id" | "site_id" | "owner_email">} RunKey */
/** @typedef {ReturnType<typeof tickClock>} Tick */
/** @typedef {{
 *   prompts: string[], engines: Array<{ key: string, model?: string }>,
 *   items?: Array<{ p: number, e: number, r: number }>, variants?: Array<{ persona: string, place: string }>,
 *   facts?: string, judge?: ReturnType<typeof judgeEngine>,
 *   brand: { name: string, aliases?: string[], host?: string }, competitors?: Array<{ name: string, host?: string }>,
 *   promptTags?: ReturnType<typeof promptTagOverrides>, tier?: string, areas?: Array<string | null>,
 *   products?: ReturnType<typeof productList>, market?: string, trim?: { resumesAt?: string | null },
 *   codingAgent?: { from?: number, readiness?: unknown, packages?: string[] }
 * }} VisibilityPlan the plan_json frozen when a run starts */

/** @param {string} alias
 * @param {string} ownerEmail */
const ownedBy = (alias, ownerEmail) => (ownerEmail ? ` AND ${alias}.owner_email = ?` : "");
/** @param {string} ownerEmail */
const ownerBinds = (ownerEmail) => (ownerEmail ? [ownerEmail] : []);

/** @param {string} site
 * @param {string} founders */
const PLAN_SQL = (
  site,
  founders
) => `((${site}.access_mode = 'founder-override' AND ${site}.owner_email IN ${founders}) OR EXISTS (
  SELECT 1 FROM offer_entitlements e
  WHERE e.owner_email = ${site}.owner_email AND e.offer_key IN (${OFFER_LIST})
    AND e.status = 'active' AND e.revoked_at IS NULL))`;

/** @param {Env} env
 * @param {{ accessMode?: string, ownerEmail?: string }} access */
export async function aiVisibilityPlan(env, access) {
  if (access.accessMode === "founder-override") return { included: true, siteLimit: FOUNDER_SITE_LIMIT };
  if (!access.ownerEmail) return { included: false, siteLimit: 0 };
  /** @type {D1Result<{ offer_key: keyof typeof AI_VISIBILITY_OFFERS }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT offer_key FROM offer_entitlements WHERE owner_email = ? AND offer_key IN (${OFFER_LIST}) AND status =
      'active' AND revoked_at IS NULL`
  )
    .bind(access.ownerEmail)
    .all();
  const planLimit = Math.max(0, ...rows.results.map((row) => AI_VISIBILITY_OFFERS[row.offer_key] || 0));
  const trial = planLimit > 0 && Boolean(await proTrialEndsAt(env, access.ownerEmail));
  const siteLimit = trial ? Math.min(planLimit, TRIAL_AI_VISIBILITY_SITES) : planLimit;
  return { included: siteLimit > 0, siteLimit, trial };
}

/** @param {VisibilitySiteRow} row */
export function siteFromRow(row) {
  const brand = parseJson(row.brand_json, {});
  return {
    id: row.id,
    host: row.target_host,
    brand: { name: brand.name || "", aliases: brand.aliases || [], host: row.target_host },
    competitors: parseJson(row.competitors_json, []),
    prompts: parseJson(row.prompts_json, []),
    personas: parseJson(row.personas_json, []),
    places: parseJson(row.places_json, []),
    facts: row.facts || "",
    autoFacts: row.auto_facts || "",
    repeats: Math.max(1, Number(row.repeats) || 1),
    dailyTop: Math.max(0, Number(row.daily_top) || 0),
    engines: parseJson(row.engines_json, []),
    local: parseJson(row.local_json, null),
    codingAgent: parseJson(row.coding_agent_json, null),
    followUpAutoTrack: Boolean(Number(row.follow_up_auto)),
    status: row.status,
    cadenceDays: row.cadence_days,
    nextRunAt: row.next_run_at,
    lastRunId: row.last_run_id || null,
    createdAt: row.created_at
  };
}

/** @param {string} iso
 * @param {number} days */
const addDays = (iso, days) => new Date(Date.parse(iso) + days * DAY_MS).toISOString();
/** @param {string} iso
 * @param {number} hours */
const addHours = (iso, hours) => new Date(Date.parse(iso) + hours * 3_600_000).toISOString();

/** @param {Env} env
 * @param {VisibilitySite} site
 * @param {string[]} prompts
 * @param {Array<{ key: string, model?: string }>} engines
 * @param {Array<{ p: number, e: number, r: number }>} items */
function runPlan(env, site, prompts, engines, items, extra = {}) {
  return {
    ...extra,
    prompts,
    engines,
    items,
    variants: promptVariants(prompts.length, site.personas, site.places),
    facts: combinedFacts(site.facts, site.autoFacts),
    judge: judgeEngine(env),
    brand: site.local?.business
      ? { ...site.brand, aliases: [...new Set([...site.brand.aliases, site.local.business])] }
      : site.brand,
    competitors: site.competitors,
    promptTags: promptTagOverrides(site.prompts)
  };
}

/** @param {Env} env
 * @param {VisibilitySiteRow} row */
async function siteReport(env, row) {
  try {
    const saved = await env.WAITLIST_DB.prepare(
      `SELECT id, report_json FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY created_at DESC
        LIMIT 1`
    )
      .bind(row.owner_email, row.target_host, `www.${row.target_host}`)
      .first();
    return saved ? parseJson((await hydrateReportRow(env, { ...saved }))?.report_json, null) : null;
  } catch {
    return null;
  }
}

/** @param {Env} env
 * @param {VisibilitySiteRow} row
 * @param {VisibilitySite} site
 * @param {Awaited<ReturnType<typeof siteReport>>} report
 * @param {string} tier
 * @param {string} now
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher */
async function codingAgentQuestions(env, row, site, report, tier, now, fetcher) {
  try {
    const judge = judgeEngine(env);
    const allowance = await monthlyAllowance(env, row.owner_email, tier || "");
    try {
      return await prepareCodingAgent(env, {
        row,
        brand: site.brand,
        facts: combinedFacts(site.facts, site.autoFacts),
        rivals: site.competitors
          .map((/** @type {{ name: string, host?: string }} */ entity) => entity.name)
          .filter(Boolean),
        report,
        judge,
        allowance,
        fetcher,
        now
      });
    } finally {
      await recordSpend(env, row.owner_email, `${judge?.key || "ai"}-ai-answers`, allowance);
    }
  } catch {
    return { prompts: [], readiness: null };
  }
}

/** @param {Array<{ key: string }>} engines the site's engines
 * @param {number} from the index of the first coding agent question in the plan's prompts
 * @param {number} count how many coding agent questions there are
 * @returns {Array<{ p: number, e: number, r: number }>} one answer per coding agent question from each engine that
 *   answers as a model, capped so the extra questions stay a small part of a run */
export function codingAgentItems(engines, from, count) {
  const models = engines
    .map((engine, index) => ({ engine, index }))
    .filter(({ engine }) => CODING_AGENT_ENGINES.includes(engine.key));
  const items = [];
  for (let k = 0; k < count; k += 1)
    for (const { index } of models)
      if (items.length < CODING_AGENT_LIMITS.items) items.push({ p: from + k, e: index, r: 0 });
  return items;
}

/** @param {VisibilityPlan} plan
 * @param {number} promptIndex */
const codingItem = (plan, promptIndex) =>
  Boolean(plan?.codingAgent) && promptIndex >= Number(plan?.codingAgent?.from ?? Infinity);

/** @param {Env} env
 * @param {VisibilitySiteRow} row */
async function withinSiteLimit(env, row) {
  const accessMode = await trustedAccessMode(env, row.owner_email, row.access_mode);
  const { siteLimit } = await aiVisibilityPlan(env, { ownerEmail: row.owner_email, accessMode });
  const ahead = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS n FROM ai_visibility_sites WHERE owner_email = ? AND (created_at < ? OR (created_at = ? AND
      id < ?))`
  )
    .bind(row.owner_email, row.created_at, row.created_at, row.id)
    .first();
  return Number(ahead?.n || 0) < Number(siteLimit || 0);
}

/** @param {Array<{ p: number, e: number }>} items the answers a run would ask, by question p and engine e
 * @param {(item: { p: number, e: number }) => number} costOf what one answer is expected to cost
 * @param {number} leftUsd what is left of the customer's data allowance
 * @returns {{ items: Array<any>, planned: number, asked: number }} the run cut to whole questions, top questions
 *   first, that fit what is left; every answer to a question is kept or dropped together */
export function fitQuestionsToAllowance(items, costOf, leftUsd) {
  const perQuestion = new Map();
  for (const item of items) perQuestion.set(item.p, (perQuestion.get(item.p) || 0) + Math.max(0, costOf(item) || 0));
  const questions = [...perQuestion.keys()].sort((a, b) => a - b);
  const kept = new Set();
  let spent = 0;
  for (const question of questions) {
    const cost = perQuestion.get(question);
    if (spent + cost > leftUsd + 1e-9) break;
    kept.add(question);
    spent += cost;
  }
  return { items: items.filter((item) => kept.has(item.p)), planned: questions.length, asked: kept.size };
}

/** @param {Env} env
 * @param {VisibilitySiteRow} row
 * @param {string} tier
 * @param {Array<{ key: string }>} siteEngines
 * @param {Array<{ p: number, e: number, r: number }>} items
 * @param {string} now
 * @param {ReturnType<typeof answerCosts>} costs */
async function trimToAllowance(env, row, tier, siteEngines, items, now, costs) {
  if (!items.length || !tier || tier === "founder") return { items, trim: null };
  const allowance = await monthlyAllowance(env, row.owner_email, tier, Date.parse(now));
  const unit = await costs();
  const fitted = fitQuestionsToAllowance(items, (item) => unit[siteEngines[item.e]?.key] ?? 0, allowance.left);
  if (fitted.asked === fitted.planned) return { items, trim: null };
  const limit = allowance.tightest === "month" ? "month" : "day";
  const at = Date.parse(now);
  return {
    items: fitted.items,
    trim: {
      planned: fitted.planned,
      asked: fitted.asked,
      reason: "allowance",
      limit,
      resumesAt: limit === "month" ? nextMonthStart(at) : nextUtcMidnight(at)
    }
  };
}

/** @param {Env} env */
function answerCosts(env) {
  let costs = null;
  return async () => (costs ||= answerUnitCosts(env, { queued: true, measured: await recentAnswerCosts(env) }));
}

/** @param {Env} env
 * @param {Array<{ key: string, model?: string }>} engines
 * @param {string} now
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {Tick} tick */
async function startDueRuns(env, engines, now, fetcher, tick, ownerEmail = "") {
  const db = env.WAITLIST_DB;
  const founders = await founderOwnersSql(env, "ai_visibility_sites");
  /** @type {D1Result<VisibilitySiteRow>} */
  const due = await db
    .prepare(
      `SELECT * FROM ai_visibility_sites s WHERE s.status = 'active' AND s.next_run_at <= ? AND ${PLAN_SQL("s", founders)} AND
        NOT EXISTS (SELECT 1 FROM ai_visibility_runs r WHERE r.site_id = s.id AND r.status = 'running')${ownedBy("s", ownerEmail)} ORDER BY
        s.next_run_at ASC LIMIT ?`
    )
    .bind(now, ...ownerBinds(ownerEmail), STARTS_PER_TICK)
    .all();
  let started = 0;
  const costs = answerCosts(env);
  for (const row of due.results) {
    if (!tick.open()) break;
    const site = siteFromRow(row);
    const { prompts, areas } = sitePrompts(site);
    const next = addDays(now, Math.max(1, Number(row.cadence_days) || 7));
    if (!(await withinSiteLimit(env, row))) {
      await db
        .prepare(`UPDATE ai_visibility_sites SET next_run_at = ?, updated_at = ? WHERE id = ? AND next_run_at = ?`)
        .bind(next, now, row.id, row.next_run_at)
        .run();
      continue;
    }
    const id = crypto.randomUUID();
    const moved = await db
      .prepare(
        `UPDATE ai_visibility_sites SET next_run_at = ?, last_run_id = ?, updated_at = ? WHERE id = ? AND next_run_at =
          ? AND status = 'active'`
      )
      .bind(next, prompts.length ? id : row.last_run_id, now, row.id, row.next_run_at)
      .run();
    if (!moved.meta.changes || !prompts.length) continue;
    const tier = await paidPlanKey(
      env,
      row.owner_email,
      await trustedAccessMode(env, row.owner_email, row.access_mode)
    );
    const siteEngines = enginesForSite(engines, site.engines);
    const items = probeEnginesOff(
      buildRunItems({
        prompts: prompts.length,
        engines: siteEngines,
        repeats: Math.min(site.repeats, repeatLimit(tier)),
        cap: RUN_ANSWER_CAP[tier] || prompts.length * siteEngines.length
      }),
      siteEngines,
      enginesOff()
    );
    const report = await siteReport(env, row);
    const products = report ? productList(storeProducts(report)) : [];
    const market = await siteMarket(env, row.owner_email, row.target_host);
    const coding = await codingAgentQuestions(env, row, site, report, tier, now, fetcher);
    const codingItems = codingAgentItems(siteEngines, prompts.length, coding.prompts.length);
    const fitted = await trimToAllowance(env, row, tier, siteEngines, [...items, ...codingItems], now, costs);
    if (!fitted.items.length) {
      await db
        .prepare(`UPDATE ai_visibility_sites SET next_run_at = ?, updated_at = ? WHERE id = ? AND next_run_at = ?`)
        .bind(fitted.trim?.resumesAt || next, now, row.id, next)
        .run();
      console.info(JSON.stringify({ aiVisibilityDeferred: { site: row.id, until: fitted.trim?.resumesAt || next } }));
      continue;
    }
    const plan = runPlan(env, site, [...prompts, ...coding.prompts], siteEngines, fitted.items, {
      tier,
      areas,
      products,
      market,
      ...(fitted.trim ? { trim: fitted.trim } : {}),
      ...(codingItems.length
        ? {
            codingAgent: {
              from: prompts.length,
              readiness: coding.readiness,
              packages: coding.readiness?.packages || []
            }
          }
        : {})
    });
    await db
      .prepare(
        `INSERT INTO ai_visibility_runs (id, site_id, owner_email, status, plan_json, total, cursor, started_at) VALUES
          (?, ?, ?, 'running', ?, ?, 0, ?)`
      )
      .bind(id, row.id, row.owner_email, JSON.stringify(plan), plan.items.length, now)
      .run();
    started += 1;
  }
  return started;
}

/** @param {Env} env
 * @param {Array<{ key: string, model?: string }>} engines
 * @param {string} now
 * @param {Tick} tick */
async function startDailyRuns(env, engines, now, tick, ownerEmail = "") {
  const db = env.WAITLIST_DB;
  const founders = await founderOwnersSql(env, "ai_visibility_sites");
  /** @type {D1Result<VisibilitySiteRow>} */
  const due = await db
    .prepare(
      `SELECT * FROM ai_visibility_sites s WHERE s.status = 'active' AND s.daily_top > 0 AND (s.daily_next_at IS NULL OR
        s.daily_next_at <= ?) AND s.next_run_at > ? AND ${PLAN_SQL("s", founders)} AND NOT EXISTS (SELECT 1 FROM
        ai_visibility_runs r WHERE r.site_id = s.id AND (r.status = 'running' OR (r.kind = 'full' AND r.started_at > ?)))${ownedBy("s", ownerEmail)}
        ORDER BY s.daily_next_at ASC LIMIT ?`
    )
    .bind(
      now,
      addHours(now, DAILY_QUIET_HOURS.beforeFull),
      addHours(now, -DAILY_QUIET_HOURS.afterFull),
      ...ownerBinds(ownerEmail),
      STARTS_PER_TICK
    )
    .all();
  let started = 0;
  const costs = answerCosts(env);
  for (const row of due.results) {
    if (!tick.open()) break;
    const site = siteFromRow(row);
    const moved = await db
      .prepare(
        `UPDATE ai_visibility_sites SET daily_next_at = ?, updated_at = ? WHERE id = ? AND daily_next_at IS ? AND
          status = 'active'`
      )
      .bind(addDays(now, 1), now, row.id, row.daily_next_at ?? null)
      .run();
    if (!moved.meta.changes || !(await withinSiteLimit(env, row))) continue;
    const tier = await paidPlanKey(
      env,
      row.owner_email,
      await trustedAccessMode(env, row.owner_email, row.access_mode)
    );
    const all = sitePrompts(site);
    const prompts = all.prompts.slice(0, dailyTopFor(site.dailyTop, tier, all.prompts.length));
    const areas = all.areas ? all.areas.slice(0, prompts.length) : null;
    if (!prompts.length) continue;
    const siteEngines = enginesForSite(engines, site.engines).filter((engine) => !enginesOff().has(engine.key));
    if (!siteEngines.length) continue;
    const fitted = await trimToAllowance(
      env,
      row,
      tier,
      siteEngines,
      dailyRunItems({
        prompts: prompts.length,
        engines: siteEngines,
        cap: DAILY_ANSWER_CAP[/** @type {keyof typeof DAILY_ANSWER_CAP} */ (tier)] || 0,
        day: Math.floor(Date.parse(now) / 86_400_000)
      }),
      now,
      costs
    );
    const items = fitted.items;
    if (!items.length) continue;
    await db
      .prepare(
        `INSERT INTO ai_visibility_runs (id, site_id, owner_email, status, plan_json, total, cursor, started_at, kind)
          VALUES (?, ?, ?, 'running', ?, ?, 0, ?, 'daily')`
      )
      .bind(
        crypto.randomUUID(),
        row.id,
        row.owner_email,
        JSON.stringify(
          runPlan(env, site, prompts, siteEngines, items, {
            tier,
            areas,
            ...(fitted.trim ? { trim: fitted.trim } : {}),
            market: await siteMarket(env, row.owner_email, row.target_host)
          })
        ),
        items.length,
        now
      )
      .run();
    started += 1;
  }
  return started;
}

/** @param {VisibilityPlan["brand"] | undefined} brand */
const brandNames = (brand) => [brand?.name, ...(brand?.aliases || []), brand?.host].filter(Boolean);

/** @param {VisibilityPlan} plan */
const rivalNames = (plan) => (plan.competitors || []).map((entity) => entity.name).filter(Boolean);

/** @param {Env} env
 * @param {VisibilityPlan} plan
 * @param {string} text
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher */
async function judged(env, plan, text, fetcher, allowance = null) {
  if (!plan.judge) return null;
  try {
    const reply = await askJudge(
      env,
      plan.judge,
      judgePrompt({ brand: plan.brand, facts: plan.facts, answer: text, rivals: rivalNames(plan) }),
      fetcher,
      { allowance }
    );
    return parseJudgeReply(reply, { brand: plan.brand?.name || "", rivals: rivalNames(plan) });
  } catch {
    return null;
  }
}

const AI_MODE_COST_USD = 0.004;

/** @param {VisibilityPlan} plan
 * @param {number} promptIndex
 * @param {RunKey | null} [run] */
const askContext = (plan, promptIndex, run = null) => ({
  location: plan.areas?.[promptIndex] || plan.variants?.[promptIndex]?.place || "",
  market: askMarket(plan.market),
  ...(run ? { owner: run.owner_email || "", plan: plan.tier || "" } : {})
});

/** @param {Env} env
 * @param {RunKey} run
 * @param {VisibilityPlan} plan
 * @param {number} promptIndex
 * @param {string} prompt
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher */
async function askAiMode(env, run, plan, promptIndex, prompt, fetcher) {
  const engine = (plan.engines || []).find((item) => item.key === AI_MODE_ENGINE) || { key: AI_MODE_ENGINE };
  const allowance = await monthlyAllowance(env, run.owner_email, plan.tier || "");
  if (!(await allowance.take(AI_MODE_COST_USD))) throw new Error("This month's Google data allowance is used up.");
  try {
    return await askEngine(env, engine, prompt, fetcher, askContext(plan, promptIndex));
  } finally {
    await recordSpend(env, run.owner_email, "dataforseo-ai-answers", allowance);
  }
}

/** @param {any} env @param {string} step @param {unknown} caught */
const logStep = (env, step, caught) => logServerError(env, `ai-visibility:${step}`, caught);

/** @param {any} caught @param {string} engine */
function engineFailure(caught, engine) {
  console.warn("AI answer failed", engine, caught?.name || "", cleanText(caught?.message || "", 300));
  return engineFailureText(caught);
}

/** @param {Env} env
 * @param {RunKey} run
 * @param {VisibilityPlan} plan
 * @param {number} index
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {string} now */
async function queueAnswer(env, run, plan, index, fetcher, now) {
  const { prompt, promptIndex, engine } = planItem(plan, index);
  if (!scrapedEngine(env, engine.key)) return false;
  const variant = plan.variants?.[promptIndex] || { persona: "", place: "" };
  const allowance = await monthlyAllowance(env, run.owner_email, plan.tier || "", Date.parse(now));
  if (!(await allowance.take(QUEUED_ANSWER_COST_USD))) return false;
  try {
    const taskId = await postAnswerTask(
      env,
      engine.key,
      askedPrompt(prompt, variant),
      fetcher,
      askContext(plan, promptIndex)
    );
    await env.WAITLIST_DB.prepare(
      `INSERT OR IGNORE INTO ai_answer_tasks (task_id, run_id, item_index, provider, posted_at) VALUES (?, ?, ?, ?, ?)`
    )
      .bind(taskId, run.id, index, engine.key, now)
      .run();
    return true;
  } catch {
    allowance.refund(QUEUED_ANSWER_COST_USD);
    return false;
  } finally {
    await recordSpend(env, run.owner_email, "dataforseo-ai-answers", allowance, Date.parse(now));
  }
}

/** @param {Env} env
 * @param {RunKey} run
 * @param {VisibilityPlan} plan
 * @param {number} index
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {string} now */
async function sampleOne(env, run, plan, index, fetcher, now) {
  const { prompt, promptIndex, engine } = planItem(plan, index);
  const coding = codingItem(plan, promptIndex);
  if (!coding && (await queueAnswer(env, run, plan, index, fetcher, now).catch(() => false))) return "queued";
  const variant = coding ? { persona: "", place: "" } : plan.variants?.[promptIndex] || { persona: "", place: "" };
  if (engine.key === AI_MODE_ENGINE) {
    let answer = null;
    let error = null;
    try {
      answer = await askAiMode(env, run, plan, promptIndex, askedPrompt(prompt, variant), fetcher);
    } catch (caught) {
      error = engineFailure(caught, engine.key);
    }
    return recordSample(env, run, plan, index, { answer, error }, fetcher, now);
  }
  const allowance = await monthlyAllowance(env, run.owner_email, plan.tier || "");
  try {
    let answer = null;
    let error = null;
    try {
      answer = await askEngine(env, engine, askedPrompt(prompt, variant), fetcher, {
        ...askContext(plan, promptIndex, run),
        ...(coding ? { system: CODING_AGENT_SYSTEM, location: "" } : {}),
        allowance
      });
    } catch (caught) {
      error = engineFailure(caught, engine.key);
    }
    return await recordSample(env, run, plan, index, { answer, error }, fetcher, now, allowance);
  } finally {
    await recordSpend(env, run.owner_email, `${engine.key}-ai-answers`, allowance);
  }
}

/** @param {Env} env
 * @param {RunKey} run
 * @param {VisibilityPlan} plan
 * @param {number} index
 * @param {{ answer?: Awaited<ReturnType<typeof askEngine>> | null, error?: string | null }} outcome
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {string} now */
async function recordSample(env, run, plan, index, outcome, fetcher, now, allowance = null) {
  const empty = Boolean(outcome.answer) && !String(outcome.answer.text || "").trim();
  const answer = empty ? null : outcome.answer;
  const error = empty ? "The engine sent back an empty answer." : outcome.error;
  const { prompt, promptIndex, engine, repeat } = planItem(plan, index);
  const coding = codingItem(plan, promptIndex);
  const variant = coding ? { persona: "", place: "" } : plan.variants?.[promptIndex] || { persona: "", place: "" };
  const scored = answer ? analyzeAnswer(answer, plan) : null;
  const depth =
    !coding && scored?.mentioned && engine.key !== "brave"
      ? answerDepth(answer.text, brandNames(plan.brand), await judged(env, plan, answer.text, fetcher, allowance))
      : null;
  const followUps = !coding && answer?.followUps?.length ? answer.followUps : null;
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ai_visibility_samples (run_id, item_index, site_id, provider, model, prompt, answer_excerpt,
      citations_json, mentioned, cited, position, competitors_json, cited_hosts_json, error, created_at, repeat_index,
      persona, place, sentiment, analysis_json, market) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?)`
  )
    .bind(
      run.id,
      index,
      run.site_id,
      engine.key,
      answer?.model || engine.model,
      prompt,
      answer ? answer.text.slice(0, AI_VISIBILITY_LIMITS.answerExcerpt) : "",
      JSON.stringify(answer?.citations || []),
      scored?.mentioned ? 1 : 0,
      scored?.cited ? 1 : 0,
      scored?.position ?? null,
      JSON.stringify(scored?.competitors || []),
      JSON.stringify(scored?.citedHosts || []),
      error,
      now,
      repeat || 0,
      variant.persona || "",
      variant.place || "",
      depth?.sentiment || null,
      JSON.stringify({
        ...(depth
          ? { objections: depth.objections, wrongFacts: depth.wrongFacts, aspects: depth.aspects, judged: depth.judged }
          : {}),
        ...(scored ? { strength: scored.strength, sourceRank: scored.sourceRank, sources: scored.sources } : {}),
        ...(answer && plan.products?.length && !coding
          ? { products: productMentions(answer.text, plan.products) }
          : {}),
        ...(coding ? { coding: true } : {}),
        ...(coding && answer
          ? {
              agent: agentPick(
                answer.text,
                { ...plan.brand, packages: plan.codingAgent?.packages || [] },
                plan.competitors || []
              )
            }
          : {}),
        ...(answer?.via ? { via: answer.via } : {}),
        ...(answer?.fanOut ? { fanOut: answer.fanOut } : {}),
        ...(answer?.retrieved ? { retrieved: answer.retrieved } : {}),
        ...(typeof answer?.searched === "boolean" ? { searched: answer.searched } : {}),
        ...(answer?.searches ? { searches: answer.searches } : {}),
        ...(answer?.sourcesListed ? { sourcesListed: true } : {}),
        ...(answer?.brands ? { brands: answer.brands } : {}),
        ...(followUps ? { followUps } : {})
      }),
      plan.market || ""
    )
    .run();
  if (followUps && inserted.meta?.changes)
    await saveFollowUps(env, {
      siteId: run.site_id,
      owner: run.owner_email,
      engine: engine.key,
      prompt,
      questions: followUps,
      at: now
    }).catch((caught) => logStep(env, `follow-ups:${run.id}`, caught));
  return error ? "error" : "ok";
}

/** @param {D1Database} db
 * @param {Array<{ run: VisibilityRunRow, to: number, index: number, started: boolean }>} claims */
async function releaseUnasked(db, claims) {
  const byRun = new Map();
  for (const claim of claims) {
    const range = byRun.get(claim.run.id) || { from: Infinity, to: claim.to };
    if (!claim.started) range.from = Math.min(range.from, claim.index);
    byRun.set(claim.run.id, range);
  }
  for (const [id, range] of byRun)
    if (Number.isFinite(range.from))
      await db
        .prepare(`UPDATE ai_visibility_runs SET cursor = ? WHERE id = ? AND cursor = ? AND status = 'running'`)
        .bind(range.from, id, range.to)
        .run();
}

/** @param {Env} env
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {string} now
 * @param {Tick} tick */
async function sampleRuns(env, fetcher, now, tick, ownerEmail = "") {
  const db = env.WAITLIST_DB;
  const stopAt = Math.min(Date.now() + SAMPLE_WINDOW_MS, tick.deadline);
  let budget = SAMPLES_PER_TICK;
  let sampled = 0;
  const founders = await founderOwnersSql(env, "ai_visibility_sites");
  while (budget > 0 && Date.now() < stopAt) {
    const paused = await scheduledAiPause(env, now);
    if (paused) {
      await notePausedOnce(env, "ai-visibility", paused, now).catch(() => false);
      break;
    }
    /** @type {D1Result<VisibilityRunRow>} */
    const runs = await db
      .prepare(
        `SELECT r.* FROM ai_visibility_runs r JOIN ai_visibility_sites s ON s.id = r.site_id WHERE r.status = 'running'
          AND r.cursor < r.total AND ${PLAN_SQL("s", founders)}${ownedBy("r", ownerEmail)} ORDER BY r.started_at ASC LIMIT 4`
      )
      .bind(...ownerBinds(ownerEmail))
      .all();
    /** @type {Array<{ run: VisibilityRunRow, plan: VisibilityPlan, index: number, to: number, started: boolean }>} */
    const claims = [];
    for (const run of runs.results) {
      if (budget <= 0) break;
      const take = Math.min(CLAIM_SIZE, budget, run.total - run.cursor);
      const claimed = await db
        .prepare(
          `UPDATE ai_visibility_runs SET cursor = ?, claimed_at = ? WHERE id = ? AND cursor = ? AND status = 'running'`
        )
        .bind(run.cursor + take, now, run.id, run.cursor)
        .run();
      if (!claimed.meta.changes) continue;
      budget -= take;
      const plan = parseJson(run.plan_json, null);
      for (let index = run.cursor; index < run.cursor + take; index += 1)
        claims.push({ run, plan, index, to: run.cursor + take, started: false });
    }
    if (!claims.length) break;
    try {
      await runBounded(claims, SAMPLE_CONCURRENCY, async (claim) => {
        if (Date.now() >= stopAt) return;
        claim.started = true;
        await sampleOne(env, claim.run, claim.plan, claim.index, fetcher, now);
      });
    } finally {
      await releaseUnasked(db, claims);
    }
    sampled += claims.filter((claim) => claim.started).length;
  }
  return sampled;
}

const ANSWER_WAIT_MS = 60_000;
const ANSWER_GIVE_UP_MS = 2 * 3_600_000;
const ANSWER_COLLECT_LIMIT = 120;

/** @param {Env} env
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {string} now
 * @param {Tick} tick */
async function collectAnswers(env, fetcher, now, tick, ownerEmail = "") {
  const db = env.WAITLIST_DB;
  const rows =
    /** @type {D1Result<{ task_id: string, run_id: string, item_index: number, provider: string, posted_at: string, owner_email: string | null, site_id: string, plan_json: string | null, run_status: string | null }>} */ (
      await db
        .prepare(
          `SELECT t.task_id, t.run_id, t.item_index, t.provider, t.posted_at, r.owner_email, r.site_id, r.plan_json,
            r.status AS run_status FROM ai_answer_tasks t LEFT JOIN ai_visibility_runs r ON r.id = t.run_id WHERE
            t.status = 'posted' AND t.posted_at <= ?${ownedBy("r", ownerEmail)} ORDER BY t.posted_at ASC LIMIT ?`
        )
        .bind(new Date(Date.parse(now) - ANSWER_WAIT_MS).toISOString(), ...ownerBinds(ownerEmail), ANSWER_COLLECT_LIMIT)
        .all()
    ).results || [];
  let collected = 0;
  await runBounded(rows, SAMPLE_CONCURRENCY, async (row) => {
    if (!tick.open()) return;
    const live = row.run_status === "running";
    const outcome = live
      ? await collectAnswerTask(env, row.provider, row.task_id, fetcher)
      : { status: "failed", error: "" };
    if (
      outcome.status === "posted" &&
      (!tick.open() || Date.parse(now) - Date.parse(row.posted_at) <= ANSWER_GIVE_UP_MS)
    )
      return;
    const done = outcome.status === "done";
    const claimed = await db
      .prepare(`UPDATE ai_answer_tasks SET status = ?, done_at = ? WHERE task_id = ? AND status = 'posted'`)
      .bind(done ? "done" : "failed", now, row.task_id)
      .run();
    if (claimed.meta?.changes && outcome.unbilled)
      await refundSpend(
        env,
        row.owner_email || "",
        "dataforseo-ai-answers",
        QUEUED_ANSWER_COST_USD,
        Date.parse(row.posted_at)
      );
    if (!claimed.meta?.changes || !live) return;
    await recordSample(
      env,
      {
        id: row.run_id,
        site_id: row.site_id,
        owner_email: /** @type {string} selected with a live run, so set */ (row.owner_email)
      },
      parseJson(row.plan_json, {}),
      Number(row.item_index),
      done
        ? { answer: outcome.answer, error: null }
        : { answer: null, error: outcome.error || "The answer did not arrive within 2 hours." },
      fetcher,
      now
    );
    collected += 1;
  });
  if (!ownerEmail)
    await db
      .prepare(`DELETE FROM ai_answer_tasks WHERE status != 'posted' AND done_at < ?`)
      .bind(addDays(now, -7))
      .run();
  return collected;
}

/** @param {Env} env
 * @param {VisibilityPlan} plan
 * @param {Array<{ source: string, prompt: string }>} lost
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher */
async function draftWinBacks(env, plan, lost, fetcher, allowance = null) {
  if (!plan.judge || !lost.length) return lost;
  const drafted = await runBounded(lost.slice(0, WIN_BACK_LIMIT), 3, async (row) => {
    try {
      const reply = await askJudge(
        env,
        plan.judge,
        winBackPrompt({ brand: plan.brand, facts: plan.facts, lost: row }),
        fetcher,
        { allowance }
      );
      const draft = parseWinBack(reply);
      return draft ? { ...row, draft } : row;
    } catch {
      return row;
    }
  });
  return [...drafted, ...lost.slice(WIN_BACK_LIMIT)];
}

/** @param {Env} env
 * @param {VisibilityPlan} plan
 * @param {Array<Parameters<typeof forumReplyPrompt>[0]["thread"]>} threads
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher */
async function draftForumReplies(env, plan, threads = [], fetcher, allowance = null) {
  if (!plan.judge || !threads.length) return threads;
  const limit = DEPTH_LIMITS.forumDrafts;
  const drafted = await runBounded(threads.slice(0, limit), 3, async (thread) => {
    try {
      const reply = await askJudge(
        env,
        plan.judge,
        forumReplyPrompt({ brand: plan.brand, facts: plan.facts, thread }),
        fetcher,
        { allowance }
      );
      const draft = parseForumReply(reply);
      return draft ? { ...thread, draft } : thread;
    } catch {
      return thread;
    }
  });
  return [...drafted, ...threads.slice(limit)];
}

/** @param {Env} env
 * @param {string} now */
async function giveUpStalledRuns(env, now) {
  await env.WAITLIST_DB.prepare(
    `UPDATE ai_visibility_runs SET cursor = total, claimed_at = COALESCE(claimed_at, started_at) WHERE status =
      'running' AND cursor < total AND started_at < ?`
  )
    .bind(addHours(now, -RUN_GIVE_UP_HOURS))
    .run();
}

/** @param {Env} env
 * @param {string} now
 * @param {import("./ai-visibility-alerts.js").PageFetcher} pageFetcher
 * @param {import("./webhooks.js").FanOutOptions} webhookOptions
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {Tick} tick */
async function finishRuns(env, now, pageFetcher, webhookOptions, fetcher, tick, ownerEmail = "") {
  const db = env.WAITLIST_DB;
  const lostBefore = new Date(Date.parse(now) - LOST_CLAIM_MINUTES * 60_000).toISOString();
  /** @type {D1Result<VisibilityRunRow & { answered: number }>} */
  const ready = await db
    .prepare(
      `SELECT r.*, (SELECT COUNT(*) FROM ai_visibility_samples x WHERE x.run_id = r.id) AS answered FROM
        ai_visibility_runs r WHERE r.status = 'running' AND r.cursor >= r.total AND NOT EXISTS (SELECT 1 FROM
        ai_answer_tasks t WHERE t.run_id = r.id AND t.status = 'posted')${ownedBy("r", ownerEmail)} LIMIT 20`
    )
    .bind(...ownerBinds(ownerEmail))
    .all();
  let finished = 0;
  for (const run of ready.results) {
    if (!tick.open()) break;
    if (Number(run.answered) < run.total && !(run.claimed_at && run.claimed_at <= lostBefore)) continue;
    const plan = parseJson(run.plan_json, {});
    const asked = await runSamples(env, run.id, { withCoding: true });
    const samples = asked.filter((/** @type {ReturnType<typeof sampleFromRow>} */ sample) => !sample.coding);
    const summary = summarizeRun(samples, plan);
    summary.errors += Math.max(0, run.total - asked.length);
    if (plan.codingAgent)
      summary.codingAgent = codingAgentSummary(
        asked.filter((/** @type {ReturnType<typeof sampleFromRow>} */ sample) => sample.coding),
        plan
      );
    summary.engines = (plan.engines || []).map((/** @type {{ key: string }} */ engine) => engine.key);
    if (plan.market) summary.market = plan.market;
    if (plan.trim) summary.trimmed = plan.trim;
    const daily = run.kind === "daily";
    const previous = daily ? {} : await previousSummary(env, run, plan.market);
    if (Array.isArray(plan.areas)) {
      summary.areas = areaBreakdown(samples, plan);
      summary.directories = citedDirectories(samples);
      if (!daily) summary.areaDrops = areaDrops(previous.areas || [], summary.areas);
    }
    if (!daily) summary.sentimentDrop = sentimentDrop(previous, summary);
    if (!daily) summary.visibilityDrop = visibilityDrop(previous, summary);
    if (daily) summary.kind = "daily";
    else if (plan.products?.length) summary.products = productSummary(samples, plan.products);
    summary.listPages = daily ? [] : await checkListPages(summary.listPages, plan, { fetcher: pageFetcher });
    summary.citedSources = await checkCitedSources(
      citedSourceDomains(samples, citationHost, {
        ownHost: plan.brand?.host || "",
        competitorHosts: (plan.competitors || [])
          .map((/** @type {{ name: string, host?: string }} */ entity) => entity.host)
          .filter(Boolean)
      }),
      plan,
      { fetcher: daily ? undefined : pageFetcher, listPages: summary.listPages }
    );
    const drafts = await monthlyAllowance(env, run.owner_email, plan.tier || "");
    summary.forumThreads = daily ? [] : await draftForumReplies(env, plan, summary.forumThreads, fetcher, drafts);
    const lost = await findLostCitations(env, run, samples, plan);
    summary.lostCitations = await draftWinBacks(env, plan, lost.rows, fetcher, drafts);
    await recordSpend(env, run.owner_email, `${plan.judge?.key || "ai"}-ai-drafts`, drafts);
    summary.chatgptVerdicts = withWinBacks(summary.chatgptVerdicts, summary.lostCitations);
    summary.lostCount = lost.lostCount;
    summary.lookalikes = lookalikeDomains(
      plan.brand?.host || "",
      samples,
      (plan.competitors || [])
        .map((/** @type {{ name: string, host?: string }} */ entity) => entity.host)
        .filter(Boolean)
    );
    if (!daily) summary.googleAiExclusion = await googleAiSignal(env, run, plan, now);
    summary.recommendations = daily ? [] : aiVisibilityRecommendations(summary, plan);
    const done = await db
      .prepare(
        `UPDATE ai_visibility_runs SET status = 'done', plan_json = '{}', summary_json = ?, finished_at = ? WHERE id = ? AND
          status = 'running'`
      )
      .bind(JSON.stringify(summary), now, run.id)
      .run();
    if (done.meta.changes) {
      finished += 1;
      await autoTrackFollowUps(env, run.site_id, plan, now).catch((caught) =>
        logStep(env, `auto-track:${run.id}`, caught)
      );
      const realLosses = summary.lostCitations.filter(
        (/** @type {{ withinNoise?: boolean }} */ row) => !row.withinNoise
      );
      if (realLosses.length)
        await sendCitationAlerts(env, run, plan, realLosses, webhookOptions, summary.lostCount).catch((caught) =>
          logStep(env, `alert:citation-lost:${run.id}`, caught)
        );
      if (summary.areaDrops?.length)
        await sendAreaAlerts(env, run, plan, summary.areaDrops, webhookOptions, areaAlertVisibility(summary)).catch(
          (caught) => logStep(env, `alert:area-dropped:${run.id}`, caught)
        );
      if (summary.sentimentDrop)
        await sendSentimentAlerts(env, run, plan, summary.sentimentDrop, webhookOptions).catch((caught) =>
          logStep(env, `alert:sentiment-dropped:${run.id}`, caught)
        );
      if (summary.visibilityDrop)
        await sendVisibilityAlerts(env, run, plan, summary.visibilityDrop, {
          ...webhookOptions,
          coveredByAreas: !visibilityAlertNeeded(summary)
        }).catch((caught) => logStep(env, `alert:visibility-dropped:${run.id}`, caught));
    }
  }
  return finished;
}

/** @param {Env} env
 * @param {RunKey} run
 * @param {VisibilityPlan} plan
 * @param {string} now */
async function googleAiSignal(env, run, plan, now) {
  try {
    const host = plan.brand?.host || "";
    const domain = registrableDomain(host);
    if (!domain) return null;
    const since = new Date(Date.parse(now) - 35 * DAY_MS).toISOString();
    const [snapshots, days] = await Promise.all([
      env.WAITLIST_DB.prepare(
        `SELECT keyword, market, checked_at, position, ai_sources_json FROM serp_snapshots WHERE owner_email = ? AND
          site_domain = ? AND checked_at >= ? AND ai_sources_json IS NOT NULL ORDER BY checked_at DESC LIMIT 2000`
      )
        .bind(run.owner_email, domain, since)
        .all(),
      env.WAITLIST_DB.prepare(
        `SELECT day, impressions FROM gsc_ai_history WHERE owner_email = ? AND target_host IN (?, ?) AND source =
          'google' AND day >= ?`
      )
        .bind(run.owner_email, host, `www.${host}`, since.slice(0, 10))
        .all()
    ]);
    return googleAiExclusion(
      /** @type {Parameters<typeof googleAiExclusion>[0]} */ (
        /** @type {unknown} */ ({
          domain,
          snapshots: (snapshots.results || []).map((/** @type {Record<string, unknown>} */ row) => ({
            keyword: row.keyword,
            market: row.market,
            checkedAt: row.checked_at,
            position: row.position,
            aiSources: parseJson(row.ai_sources_json, null)
          })),
          aiDays: days.results?.length ? days.results : null
        })
      )
    );
  } catch {
    return null;
  }
}

/** @param {Env} env
 * @param {VisibilityRunRow} run */
async function previousSummary(env, run, market = "") {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT summary_json FROM ai_visibility_runs WHERE site_id = ? AND status = 'done' AND COALESCE(kind, 'full') =
      'full' AND id != ? ORDER BY finished_at DESC LIMIT 1`
  )
    .bind(run.site_id, run.id)
    .first();
  const summary = parseJson(row?.summary_json, {}) || {};
  return sameMarket(summary.market || "", market) ? summary : {};
}

const LOST_ROWS = 20;
const LOST_OVERVIEW_ROWS = 5;

/** @param {Env} env
 * @param {VisibilityRunRow} run
 * @param {Array<ReturnType<typeof sampleFromRow>>} samples
 * @param {VisibilityPlan} plan */
async function findLostCitations(env, run, samples, plan) {
  try {
    const db = env.WAITLIST_DB;
    /** @type {{ started_at: string } | null} */
    const lastFull = await db
      .prepare(
        `SELECT started_at FROM ai_visibility_runs WHERE site_id = ? AND status = 'done' AND kind = 'full' AND id != ? AND
          summary_json IS NOT NULL ORDER BY started_at DESC LIMIT 1`
      )
      .bind(run.site_id, run.id)
      .first();
    /** @type {D1Result<{ id: string, finished_at: string }>} */
    const earlier = await db
      .prepare(
        `SELECT id, finished_at FROM ai_visibility_runs WHERE site_id = ? AND status = 'done' AND id != ? AND
          summary_json IS NOT NULL AND started_at >= ? AND started_at <= ? ORDER BY started_at DESC LIMIT 12`
      )
      .bind(run.site_id, run.id, lastFull?.started_at || "", run.started_at)
      .all();
    const previous = earlier.results?.[0] || null;
    const baseline = [];
    for (const row of earlier.results || [])
      baseline.push(
        (await runSamples(env, row.id)).filter((/** @type {ReturnType<typeof sampleFromRow>} */ sample) =>
          sameMarket(/** @type {string} */ (sample.market), plan.market || "")
        )
      );
    const fromEngines = previous ? lostCitations(latestSamples(baseline), samples, plan.brand?.host || "") : [];
    const domain = registrableDomain(plan.brand?.host || "");
    /** @type {ReturnType<typeof lostOverviewCitations>} */
    let fromOverviews = [];
    if (domain && previous?.finished_at) {
      const rows = await env.WAITLIST_DB.prepare(
        `SELECT keyword, market, checked_at, ai_sources_json FROM serp_snapshots WHERE owner_email = ? AND site_domain =
          ? AND checked_at >= ? AND ai_sources_json IS NOT NULL ORDER BY checked_at DESC LIMIT 2000`
      )
        .bind(run.owner_email, domain, new Date(Date.parse(previous.finished_at) - 45 * DAY_MS).toISOString())
        .all();
      fromOverviews = lostOverviewCitations(
        (rows.results || []).map((row) => ({
          keyword: row.keyword,
          market: row.market,
          checkedAt: row.checked_at,
          aiSources: parseJson(row.ai_sources_json, [])
        })),
        domain,
        previous.finished_at
      );
    }
    const engineRows = fromEngines.slice(0, LOST_ROWS - Math.min(LOST_OVERVIEW_ROWS, fromOverviews.length));
    return {
      rows: [...engineRows, ...fromOverviews.slice(0, LOST_ROWS - engineRows.length)],
      lostCount: [...fromEngines, ...fromOverviews].filter((row) => !row.withinNoise).length
    };
  } catch (caught) {
    await logStep(env, `lost-citations:${run.id}`, caught);
    return { rows: [], lostCount: 0 };
  }
}

/** @param {any} env
 * @param {string} runId
 * @param {{ withCoding?: boolean }} [options] coding agent answers are left out unless asked for: they answer a
 *   different question (which tool would you install) and are summarised on their own
 */
export async function runSamples(env, runId, { withCoding = false } = {}) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM ai_visibility_samples WHERE run_id = ? ORDER BY item_index ASC`
  )
    .bind(runId)
    .all();
  const samples = rows.results.map(sampleFromRow);
  return withCoding
    ? samples
    : samples.filter((/** @type {ReturnType<typeof sampleFromRow>} */ sample) => !sample.coding);
}

/** @param {Record<string, unknown>} row */
function sampleFromRow(row) {
  const analysis = parseJson(row.analysis_json, {});
  return {
    index: row.item_index,
    provider: row.provider,
    model: row.model,
    prompt: row.prompt,
    error: row.error ? storedEngineFailure(row.error) : null,
    mentioned: Boolean(row.mentioned),
    cited: Boolean(row.cited),
    position: row.position ?? null,
    competitors: parseJson(row.competitors_json, []),
    citedHosts: parseJson(row.cited_hosts_json, []),
    citations: parseJson(row.citations_json, []),
    excerpt: row.answer_excerpt || "",
    repeat: row.repeat_index || 0,
    persona: row.persona || "",
    place: row.place || "",
    market: row.market || "",
    strength: analysis.strength ?? null,
    sourceRank: analysis.sourceRank ?? null,
    sources: analysis.sources ?? null,
    products: analysis.products ?? null,
    via: analysis.via || "api",
    fanOut: analysis.fanOut ?? null,
    followUps: analysis.followUps ?? null,
    retrieved: analysis.retrieved ?? null,
    searched: analysis.searched ?? null,
    searches: analysis.searches ?? null,
    sourcesListed: Boolean(analysis.sourcesListed),
    brands: analysis.brands ?? null,
    coding: Boolean(analysis.coding),
    agent: analysis.agent ?? null,
    depth: row.sentiment ? { sentiment: row.sentiment, ...analysis } : null
  };
}

/** @param {number} deadline epoch ms after which the tick starts no new work and its vendor calls are cut off */
function tickClock(deadline) {
  return {
    deadline,
    signal: AbortSignal.timeout(Math.max(0, deadline - Date.now())),
    open: () => Date.now() < deadline
  };
}

/** @param {(input: string | URL, init?: RequestInit) => Promise<Response>} fetcher
 * @param {AbortSignal} signal */
function boundedFetcher(fetcher, signal) {
  return (/** @type {string | URL} */ input, /** @type {RequestInit} */ init = {}) =>
    fetcher(input, { ...init, signal: init.signal ? AbortSignal.any([init.signal, signal]) : signal });
}

/** @param {any} env
 * @param {{ fetcher?: any, pageFetcher?: any, webhookOptions?: any, stopAt?: number, ownerEmail?: string }} [options]
 *   stopAt is the latest moment (epoch ms) the tick may run to, usually the cron lane's own deadline. The tick also
 *   never runs longer than TICK_BUDGET_MS. Every phase stops starting work at that point and vendor calls still in
 *   flight are cut off, so a hung vendor can't hold the lane; the rest waits for the next tick. `ownerEmail` limits
 *   the tick to that owner's sites and runs and skips the global clean-up, and the cron leaves it out.
 */
export async function runAiVisibility(
  env,
  { fetcher, pageFetcher, webhookOptions = {}, stopAt, ownerEmail = "" } = {}
) {
  const now = new Date().toISOString();
  const engines = configuredEngines(env, { withOptIn: true });
  if (!engines.length) return { started: 0, sampled: 0, finished: 0 };
  await refreshEngineHealth(env);
  const tick = tickClock(Math.min(Number(stopAt) || Infinity, Date.now() + TICK_BUDGET_MS));
  const asks = boundedFetcher(fetcher || safeFetch, tick.signal);
  const pages = boundedFetcher(pageFetcher || safeFetch, tick.signal);
  const started =
    (await startDueRuns(env, engines, now, asks, tick, ownerEmail)) +
    (await startDailyRuns(env, engines, now, tick, ownerEmail));
  const sampled = await sampleRuns(env, asks, now, tick, ownerEmail);
  const collected = await collectAnswers(env, asks, now, tick, ownerEmail);
  if (!ownerEmail) await giveUpStalledRuns(env, now);
  const finished = await finishRuns(env, now, pages, webhookOptions, asks, tick, ownerEmail);
  if (ownerEmail) return { started, sampled, collected, finished };
  await env.WAITLIST_DB.prepare(`DELETE FROM ai_visibility_samples WHERE created_at < ?`)
    .bind(addDays(now, -SAMPLE_RETENTION_DAYS))
    .run();
  await env.WAITLIST_DB.prepare(
    `DELETE FROM ai_visibility_runs WHERE started_at < ? AND NOT EXISTS (SELECT 1 FROM ai_visibility_sites s WHERE s.id
      = ai_visibility_runs.site_id)`
  )
    .bind(addDays(now, -1))
    .run();
  return { started, sampled, collected, finished };
}
