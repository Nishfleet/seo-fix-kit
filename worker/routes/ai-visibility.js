import {
  AI_VISIBILITY_CADENCE_DAYS,
  AI_VISIBILITY_LIMITS,
  brandFromHost,
  buildBuyerPrompts,
  analyzeAnswer,
  cleanSiteSettings,
  citationHost,
  hostMatches,
  estimateMonthlyCost,
  engineKey,
  normalizeHost,
  PROVIDER_LABELS,
  promptCount,
  unknownEngines
} from "../../shared/ai-visibility.js";
import { tableCsv } from "../../shared/table-csv.js";
import { keepSavedTags, tagPrompts } from "../../shared/ai-prompt-tags.js";
import { MONTHLY_DATA_BUDGET_USD } from "../../shared/spend-budget.js";
import {
  DEPTH_LIMITS,
  RUN_ANSWER_CAP,
  chatgptVerdicts,
  dailyTopFor,
  dailyTopLimit,
  dailyView,
  EXPLORE_DAILY_ANSWERS,
  exploreEstimate,
  modelShifts,
  promptIdeas,
  brandCategory,
  brandedPromptIdeas,
  repeatLimit,
  siteFacts,
  trendMove,
  withWinBacks
} from "../../shared/ai-visibility-depth.js";
import {
  answerUnitCosts,
  askEngine,
  configuredEngines,
  engineStatus,
  judgeEngine,
  recentAnswerCosts,
  engineFailureText,
  enginesOff,
  refreshEngineHealth
} from "../lib/ai-answer-engines.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { unpackFeatures } from "../../shared/serp-features.js";
import { latestByKeyword, topicClusters } from "../../shared/serp-insights.js";
import { trendPoint } from "../../shared/ai-visibility-trend.js";
import { withRateRanges } from "../../shared/rate-range.js";
import { askMarket, currentMarketRuns } from "../../shared/ai-visibility-market.js";
import { siteMarket } from "../lib/site-market.js";
import { topicComparison } from "../../shared/ai-visibility-topics.js";
import { PAID_POST_ESTIMATE_USD, TIME_COST_USD } from "../../shared/cited-source-value.js";
import { consensusCheck, extractClaims } from "../../shared/ai-consensus.js";
import { cachedMentions } from "../lib/link-outreach.js";
import { sitePrompts } from "../../shared/ai-visibility-local.js";
import { readSerpSnapshots, readTags } from "../lib/serp-snapshots.js";
import { dataAllowanceForOwner, monthlyAllowance, paidPlanKey, recordSpend } from "../lib/spend-budget.js";
import { ResearchError, aiSearchVolumes, llmMentions, researchOn } from "../lib/paid-research.js";
import {
  AI_VOLUME_MAX_KEYWORDS,
  LLM_MENTIONS_COST_USD,
  LLM_PLATFORMS,
  aiVolumeCostUsd,
  mentionMarket,
  mentionPlatform,
  mentionTarget,
  withAiVolumes
} from "../../shared/ai-prompt-demand.js";
import { aiVisibilityPlan, runSamples, siteFromRow } from "../lib/ai-visibility.js";
import { listFollowUps, trackFollowUp } from "../lib/ai-follow-ups.js";
import { autoTrackLimit } from "../../shared/ai-follow-ups.js";
import { cleanCodingAgentSettings } from "../../shared/coding-agent-visibility.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { latestSavedReportForDelta, ownerReportRow } from "../lib/report-data.js";
import { isSafeUuid, parseJson } from "../lib/text.js";
import { filterVisible } from "../lib/team-sites.js";

const PLAN_MESSAGE = "AI visibility tracking comes with the Pro and Agency Workspace plans.";
const RUN_NOW_COOLDOWN_HOURS = 24;
const TREND_RUNS = 12;
const DAILY_DAYS = 7;
const DAY_MS = 86_400_000;
const TOPIC_DAYS = 90;

const viaApi = (request) => new URL(request.url).pathname.startsWith("/v1/");

async function signedIn(request, env) {
  if (viaApi(request)) {
    const access = await apiAccessStatus(request, env);
    if (!access.ok) return { response: apiAccessResponse(access) };
    return { access };
  }
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  return { access };
}

const planLocked = () => json({ error: PLAN_MESSAGE, code: "PLAN_REQUIRED" }, 402);

function promptLimitProblem(list, tracked = 0) {
  if (list === undefined) return null;
  const limit = AI_VISIBILITY_LIMITS.prompts;
  const requested = promptCount(list);
  if (requested <= limit) return null;
  const room = Math.max(0, limit - tracked);
  return json(
    {
      error: `A site can track up to ${limit} questions. This request has ${requested}, so ${requested - limit} would be left out. ${
        room ? `There is room for ${room} more.` : "Remove a question before adding another."
      }`,
      code: "PROMPT_LIMIT",
      field: "prompts",
      limit,
      requested,
      room
    },
    400
  );
}

function siteIdFrom(request) {
  const match = new URL(request.url).pathname.match(/^\/(?:api|v1)\/ai-visibility\/sites\/([^/]+)/);
  const id = match ? decodeURIComponent(match[1]) : "";
  return isSafeUuid(id) ? id : "";
}

const NOT_TRACKED = "That site isn't tracked on this account.";

/** @param {Request} request @param {any} env @param {{ needsPlan?: boolean }} [options] needsPlan false lets a
 * signed-in owner without a plan still reach the route, which delete uses so a lapsed customer can tidy up
 * @returns {Promise<{ access?: any, row?: any, response?: Response }>} the caller and the site named in the path, or
 * the response that refuses them: 401 signed out, 402 no plan, 404 not this account's site */
async function siteAccess(request, env, { needsPlan = true } = {}) {
  const { access, response } = await signedIn(request, env);
  if (response) return { response };
  if (needsPlan && !(await aiVisibilityPlan(env, access)).included) return { response: planLocked() };
  const row = await ownedSite(env, access, siteIdFrom(request));
  if (!row) return { response: json({ error: NOT_TRACKED }, 404) };
  return { access, row };
}

async function ownedSite(env, access, id) {
  if (!id) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM ai_visibility_sites WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
}

async function latestReportRow(env, access, host) {
  return env.WAITLIST_DB.prepare(
    `SELECT id FROM audit_reports WHERE owner_email = ? AND target_host IN (?, ?) ORDER BY created_at DESC LIMIT 1`
  )
    .bind(access.ownerEmail, host, `www.${host}`)
    .first();
}

async function latestReport(env, access, host) {
  const row = await latestReportRow(env, access, host);
  const full = row ? await ownerReportRow(env, row.id, access) : null;
  return full ? { ...(parseJson(full.report_json, null) || {}), id: row.id } : null;
}

const runFromRow = (row) => ({
  id: row.id,
  status: row.status,
  progress: { done: Math.min(row.cursor, row.total), total: row.total },
  startedAt: row.started_at,
  finishedAt: row.finished_at || null,
  summary: parseJson(row.summary_json, null)
});

async function recentRuns(env, siteId, limit, kind = "full") {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, status, total, cursor, summary_json, started_at, finished_at FROM ai_visibility_runs WHERE site_id = ?
      AND kind = ? ORDER BY started_at DESC LIMIT ?`
  )
    .bind(siteId, kind, limit)
    .all();
  return rows.results.map(runFromRow);
}

/** @param {any} env @param {string[]} siteIds @returns {Promise<Map<string, { full: any[], daily: any[] }>>} each
 * site's latest full and daily runs, newest first, read in one query for the whole site list */
async function recentRunsBySite(env, siteIds) {
  const bySite = new Map(siteIds.map((id) => [id, { full: [], daily: [] }]));
  if (!siteIds.length) return bySite;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, site_id, kind, status, total, cursor, summary_json, started_at, finished_at FROM (SELECT *,
      ROW_NUMBER() OVER (PARTITION BY site_id, kind ORDER BY started_at DESC) AS place FROM ai_visibility_runs WHERE
      site_id IN (SELECT value FROM json_each(?)) AND kind IN ('full', 'daily')) WHERE (kind = 'full' AND place <= ?) OR
      (kind = 'daily' AND place <= ?) ORDER BY site_id, kind, started_at DESC`
  )
    .bind(JSON.stringify(siteIds), TREND_RUNS, DAILY_DAYS + 1)
    .all();
  for (const row of rows.results || [])
    bySite.get(row.site_id)?.[row.kind === "daily" ? "daily" : "full"].push(runFromRow(row));
  return bySite;
}

const recentlyStarted = (run, now = Date.now()) =>
  Boolean(run) && now - Date.parse(run.startedAt) < RUN_NOW_COOLDOWN_HOURS * 3_600_000;

async function siteView(env, row, { detail = false, runs: loaded = null } = {}) {
  const site = siteFromRow(row);
  const { full: runs, daily: dailyRuns } = loaded || (await recentRunsBySite(env, [site.id])).get(site.id);
  const latest = runs.find((run) => run.status === "done") || null;
  const running = runs.find((run) => run.status === "running") || null;
  const dailyRunning = dailyRuns.find((run) => run.status === "running") || null;
  const view = {
    ...site,
    prompts: tagPrompts(site.prompts, site.brand),
    running: running ? { startedAt: running.startedAt, progress: running.progress } : null,
    dailyRunning: Boolean(dailyRunning),
    daily: dailyView(
      dailyRuns.filter((run) => run.status === "done"),
      DAILY_DAYS
    ),
    canRunNow: !running && !dailyRunning && !recentlyStarted(runs[0]),
    latest: latest ? { id: latest.id, finishedAt: latest.finishedAt, summary: withRateRanges(latest.summary) } : null,
    market: await siteMarket(env, row.owner_email, row.target_host),
    trend: modelShifts(
      currentMarketRuns(runs.filter((run) => run.status === "done"))
        .reverse()
        .map(trendPoint)
    )
  };
  view.moves = Object.fromEntries(
    ["mentionRate", "citationRate", "share"].map((metric) => [metric, trendMove(view.trend, metric)])
  );
  const engines = new Set(view.trend.flatMap((point) => Object.keys(point.byEngine || {})));
  view.moves.byEngine = Object.fromEntries(
    [...engines].map((engine) => [
      engine,
      {
        mentionRate: trendMove(view.trend, "mentionRate", engine),
        citationRate: trendMove(view.trend, "citationRate", engine)
      }
    ])
  );
  if (detail && latest) {
    view.answers = await runSamples(env, latest.id);
    const summary = view.latest.summary;
    if (summary && summary.chatgptVerdicts === undefined)
      summary.chatgptVerdicts = withWinBacks(
        chatgptVerdicts(view.answers, { ownHost: site.brand.host, hostOf: citationHost, matches: hostMatches }),
        summary.lostCitations
      );
  }
  return view;
}

export async function getAiVisibility(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  const plan = await aiVisibilityPlan(env, access);
  const founder = access.accessMode === "founder-override";
  await refreshEngineHealth(env);
  const off = enginesOff();
  const engines = engineStatus(env).map(({ secrets, ...engine }) => ({
    ...engine,
    ...(engine.on && off.has(engine.key) ? { unpaid: off.get(engine.key)?.status === 402 ? "credit" : "key" } : {}),
    ...(founder ? { secrets } : {})
  }));
  const on = configuredEngines(env).map((engine) => engine.key);
  const tier = plan.included ? await paidPlanKey(env, access.ownerEmail, access.accessMode) : "";
  const base = {
    ok: true,
    plan: {
      ...plan,
      repeatLimit: plan.included ? repeatLimit(tier) : 1,
      dailyTopLimit: plan.included ? dailyTopLimit(tier) : 0
    },
    engines,
    ready: on.length > 0,
    demandOn: researchOn(env),
    judge: Boolean(judgeEngine(env)),
    allowanceUsd: Number.isFinite(MONTHLY_DATA_BUDGET_USD[tier]) ? MONTHLY_DATA_BUDGET_USD[tier] : null,
    runCap: RUN_ANSWER_CAP[tier] || null,
    costPerSite: estimateMonthlyCost({
      prompts: AI_VISIBILITY_LIMITS.defaultPrompts,
      providers: on,
      cadenceDays: AI_VISIBILITY_CADENCE_DAYS,
      unitCosts: answerUnitCosts(env, { queued: true, measured: await recentAnswerCosts(env) })
    })
  };
  if (!plan.included) return jsonNoStore({ ...base, sites: [] });
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM ai_visibility_sites WHERE owner_email = ? ORDER BY created_at ASC LIMIT 50`
  )
    .bind(access.ownerEmail)
    .all();
  const visible = filterVisible(access, rows.results, (item) => item.target_host);
  const runs = await recentRunsBySite(
    env,
    visible.map((row) => row.id)
  );
  const sites = [];
  for (const row of visible) sites.push(await siteView(env, row, { runs: runs.get(row.id) }));
  return jsonNoStore({ ...base, sites });
}

export async function getAiVisibilitySite(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  return jsonNoStore({ ok: true, site: await siteView(env, row, { detail: true }) });
}

async function readBody(request) {
  const input = await request.json().catch(() => null);
  return input && typeof input === "object" && !Array.isArray(input) ? input : {};
}

function engineProblem(env, engines) {
  if (!Array.isArray(engines) || !engines.length) return null;
  const on = configuredEngines(env, { withOptIn: true }).map((engine) => engine.key);
  const unknown = unknownEngines(engines);
  const onNow = on.length ? on.join(", ") : "none yet";
  if (unknown.length)
    return json(
      {
        error: `Unknown engine${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}. Use engine keys; on now: ${onNow}.`,
        field: "engines",
        code: "UNKNOWN_ENGINE",
        engines: on
      },
      400
    );
  if (on.length && !engines.some((value) => on.includes(engineKey(value))))
    return json(
      { error: `None of those engines are on. On now: ${onNow}.`, field: "engines", code: "ENGINES_OFF", engines: on },
      400
    );
  return null;
}

const siteLimitReached = (plan) =>
  json(
    {
      error: plan.trial
        ? "The Pro trial tracks 1 site. All 3 open up once your trial ends and Pro renews."
        : `Your plan tracks up to ${plan.siteLimit} sites. Remove one to add another.`,
      code: "SITE_LIMIT"
    },
    409
  );

export async function createAiVisibilitySite(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  const plan = await aiVisibilityPlan(env, access);
  if (!plan.included) return planLocked();
  const input = await readBody(request);
  const badEngines = engineProblem(env, input.engines);
  if (badEngines) return badEngines;
  const tooMany = promptLimitProblem(input.prompts);
  if (tooMany) return tooMany;
  const host = normalizeHost(input.url || input.host);
  if (!host || !host.includes("."))
    return json({ error: "Enter your site's address, like example.com.", field: "url" }, 400);

  const count = await env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS n FROM ai_visibility_sites WHERE owner_email = ?`)
    .bind(access.ownerEmail)
    .first();
  if (Number(count?.n || 0) >= plan.siteLimit) return siteLimitReached(plan);

  const report = await latestReport(env, access, host);
  const benchmarkCompetitors = (report?.competitorBenchmark?.competitors || []).map((entry) => ({
    url: entry.host || entry.url
  }));
  const settings = cleanSiteSettings({
    host,
    brand: input.brand || brandFromHost(host),
    aliases: input.aliases,
    competitors:
      Array.isArray(input.competitors) && input.competitors.length ? input.competitors : benchmarkCompetitors,
    prompts: input.prompts,
    personas: input.personas,
    places: input.places,
    facts: input.facts,
    repeats: input.repeats,
    engines: input.engines,
    local: input.local
  });
  if (settings.local === null && input.local)
    return json({ error: "Local mode needs a category and at least one area.", field: "local" }, 400);
  const prompts = settings.prompts?.length
    ? settings.prompts
    : settings.local
      ? []
      : buildBuyerPrompts({ brand: settings.brand, competitors: settings.competitors, report });
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const recent = await env.WAITLIST_DB.prepare(
    `SELECT COUNT(*) AS n FROM ai_visibility_runs WHERE owner_email = ? AND started_at > ?`
  )
    .bind(access.ownerEmail, new Date(Date.parse(now) - DAY_MS).toISOString())
    .first();
  const firstRunAt = Number(recent?.n || 0) >= plan.siteLimit ? new Date(Date.parse(now) + DAY_MS).toISOString() : now;
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ai_visibility_sites (id, owner_email, access_mode, target_host, brand_json,
      competitors_json, prompts_json, personas_json, places_json, facts, auto_facts, repeats, engines_json, local_json,
      status, cadence_days, next_run_at, created_at, updated_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11,
      ?12, ?13, ?14, 'active', ?15, ?16, ?17, ?18 WHERE (SELECT COUNT(*) FROM ai_visibility_sites WHERE owner_email =
      ?2) < ?19`
  )
    .bind(
      id,
      access.ownerEmail,
      access.accessMode === "founder-override" ? "founder-override" : "self-serve",
      host,
      JSON.stringify({ name: settings.brand.name, aliases: settings.brand.aliases }),
      JSON.stringify(settings.competitors),
      JSON.stringify(prompts),
      JSON.stringify(settings.personas),
      JSON.stringify(settings.places),
      settings.facts,
      siteFacts(report, settings.brand),
      settings.repeats,
      JSON.stringify(settings.engines),
      settings.local ? JSON.stringify(settings.local) : null,
      AI_VISIBILITY_CADENCE_DAYS,
      firstRunAt,
      now,
      now,
      plan.siteLimit
    )
    .run();
  if (!inserted.meta?.changes) {
    const tracked = await env.WAITLIST_DB.prepare(
      `SELECT 1 FROM ai_visibility_sites WHERE owner_email = ? AND target_host = ? LIMIT 1`
    )
      .bind(access.ownerEmail, host)
      .first();
    return tracked
      ? json({ error: `${host} is already tracked.`, code: "ALREADY_TRACKED" }, 409)
      : siteLimitReached(plan);
  }
  const row = await ownedSite(env, access, id);
  return jsonNoStore({ ok: true, site: await siteView(env, row) }, 201);
}

export async function updateAiVisibilitySite(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const current = siteFromRow(row);
  const input = await readBody(request);
  const badEngines = engineProblem(env, input.engines);
  if (badEngines) return badEngines;
  const tooMany = promptLimitProblem(input.prompts, current.prompts.length);
  if (tooMany) return tooMany;
  const settings = cleanSiteSettings({
    host: current.host,
    brand: input.brand ?? current.brand.name,
    aliases: input.aliases ?? current.brand.aliases,
    competitors: input.competitors ?? current.competitors,
    prompts: keepSavedTags(input.prompts, current.prompts) ?? current.prompts,
    personas: input.personas ?? current.personas,
    places: input.places ?? current.places,
    facts: input.facts ?? current.facts,
    repeats: input.repeats ?? current.repeats,
    dailyTop: input.dailyTop ?? current.dailyTop,
    engines: input.engines ?? current.engines,
    local: input.local === undefined ? (current.local ?? undefined) : input.local
  });
  if (settings.local === null && input.local)
    return json({ error: "Local mode needs a category and at least one area.", field: "local" }, 400);
  const local = settings.local || null;
  const tracked = sitePrompts({ prompts: settings.prompts || [], local }).prompts.length;
  if (!tracked) return json({ error: "Keep at least one question to track.", field: "prompts" }, 400);
  const status = input.status === "paused" || input.status === "active" ? input.status : current.status;
  const settingsChanged = ["brand", "facts", "prompts", "competitors"].some((key) => input[key] !== undefined);
  const report = settingsChanged ? await latestReport(env, access, current.host) : null;
  const tier = await paidPlanKey(env, access.ownerEmail, access.accessMode);
  const dailyTop = dailyTopFor(settings.dailyTop, tier, tracked);
  await env.WAITLIST_DB.prepare(
    `UPDATE ai_visibility_sites SET brand_json = ?, competitors_json = ?, prompts_json = ?, personas_json = ?,
      places_json = ?, facts = ?, auto_facts = ?, repeats = ?, daily_top = ?, engines_json = ?, local_json = ?, status =
      ?, updated_at = ? WHERE id = ? AND owner_email = ?`
  )
    .bind(
      JSON.stringify({ name: settings.brand.name, aliases: settings.brand.aliases }),
      JSON.stringify(settings.competitors),
      JSON.stringify(settings.prompts || []),
      JSON.stringify(settings.personas),
      JSON.stringify(settings.places),
      settings.facts,
      report ? siteFacts(report, settings.brand) || current.autoFacts : current.autoFacts,
      settings.repeats,
      dailyTop,
      JSON.stringify(settings.engines),
      local ? JSON.stringify(local) : null,
      status,
      new Date().toISOString(),
      row.id,
      access.ownerEmail
    )
    .run();
  if (typeof input.followUpAutoTrack === "boolean")
    await env.WAITLIST_DB.prepare(`UPDATE ai_visibility_sites SET follow_up_auto = ? WHERE id = ? AND owner_email = ?`)
      .bind(input.followUpAutoTrack ? 1 : 0, row.id, access.ownerEmail)
      .run();
  if (input.codingAgent !== undefined)
    await env.WAITLIST_DB.prepare(
      `UPDATE ai_visibility_sites SET coding_agent_json = ? WHERE id = ? AND owner_email = ?`
    )
      .bind(
        JSON.stringify(cleanCodingAgentSettings(input.codingAgent, current.codingAgent || {})),
        row.id,
        access.ownerEmail
      )
      .run();
  return jsonNoStore({ ok: true, site: await siteView(env, await ownedSite(env, access, row.id)) });
}

export async function runAiVisibilitySiteNow(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  if (!configuredEngines(env).length) {
    return json(
      {
        error: "AI visibility checks aren't switched on yet. They start once an answer engine is connected.",
        code: "ENGINES_OFF"
      },
      503
    );
  }
  const row = await ownedSite(env, access, siteIdFrom(request));
  if (!row) return json({ error: NOT_TRACKED }, 404);
  const [last] = await recentRuns(env, row.id, 1);
  const [lastDaily] = await recentRuns(env, row.id, 1, "daily");
  if (last?.status === "running" || lastDaily?.status === "running")
    return json({ error: "A check is already running for this site.", code: "RUNNING" }, 409);
  const now = new Date();
  if (recentlyStarted(last, now.getTime())) {
    return json({ error: "This site was checked in the last 24 hours. Try again tomorrow.", code: "COOLDOWN" }, 429);
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE ai_visibility_sites SET next_run_at = ?, status = 'active', updated_at = ? WHERE id = ? AND owner_email = ?`
  )
    .bind(now.toISOString(), now.toISOString(), row.id, access.ownerEmail)
    .run();
  return jsonNoStore({ ok: true, queued: true });
}

export async function deleteAiVisibilitySite(request, env) {
  const { row, response } = await siteAccess(request, env, { needsPlan: false });
  if (response) return response;
  const db = env.WAITLIST_DB;
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(`DELETE FROM ai_visibility_samples WHERE site_id = ?`).bind(row.id),
    db.prepare(`DELETE FROM ai_follow_up_questions WHERE site_id = ?`).bind(row.id),
    db
      .prepare(`DELETE FROM ai_visibility_runs WHERE site_id = ? AND started_at <= ?`)
      .bind(row.id, new Date(Date.parse(now) - DAY_MS).toISOString()),
    db
      .prepare(
        `UPDATE ai_visibility_runs SET status = 'done', plan_json = '{}', summary_json = NULL, finished_at =
          COALESCE(finished_at, ?) WHERE site_id = ?`
      )
      .bind(now, row.id),
    db.prepare(`DELETE FROM ai_visibility_sites WHERE id = ?`).bind(row.id)
  ]);
  return jsonNoStore({ ok: true });
}

async function peopleAlsoAsk(env, ownerEmail, host) {
  const domain = registrableDomain(host);
  if (!domain) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT keyword, features_json FROM serp_snapshots WHERE owner_email = ? AND site_domain = ? AND features_json IS
      NOT NULL ORDER BY checked_at DESC LIMIT 300`
  )
    .bind(ownerEmail, domain)
    .all()
    .catch(() => ({ results: [] }));
  const seen = new Set();
  return (rows.results || []).flatMap((row) => {
    if (seen.has(row.keyword)) return [];
    seen.add(row.keyword);
    return (unpackFeatures(row.features_json)?.questions || []).map((question) => ({
      text: question.q,
      keyword: row.keyword
    }));
  });
}

export async function getAiVisibilityIdeas(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const site = siteFromRow(row);
  const report = await latestReport(env, access, site.host);
  const fanOutRow = report?.id
    ? await env.WAITLIST_DB.prepare(
        `SELECT result_json FROM report_fan_outs WHERE report_id = ? AND owner_email = ? AND status = 'ready' LIMIT 1`
      )
        .bind(report.id, access.ownerEmail)
        .first()
    : null;
  const asked = await env.WAITLIST_DB.prepare(
    `SELECT prompt, analysis_json FROM ai_visibility_samples WHERE site_id = ? AND analysis_json LIKE '%"fanOut"%'
      ORDER BY created_at DESC LIMIT 200`
  )
    .bind(row.id)
    .all()
    .catch(() => ({ results: [] }));
  const searched = (asked.results || []).flatMap((sample) =>
    (parseJson(sample.analysis_json, {})?.fanOut || []).map((query) => ({ query, seed: sample.prompt }))
  );
  const fanOut = searched.length
    ? searched
    : (parseJson(fanOutRow?.result_json, null)?.pages || []).flatMap((page) =>
        (page.questions || []).map((question) => ({ query: question.query, seed: page.seed }))
      );
  const run = await env.WAITLIST_DB.prepare(
    `SELECT summary_json FROM ai_visibility_runs WHERE site_id = ? AND kind = 'full' AND status = 'done'
      AND summary_json IS NOT NULL ORDER BY started_at DESC LIMIT 1`
  )
    .bind(row.id)
    .first()
    .catch(() => null);
  const summary = parseJson(run?.summary_json, null) || {};
  const ideas = promptIdeas({
    tracked: site.prompts.map((prompt) => prompt.text),
    brandNames: [site.brand.name, ...site.brand.aliases, site.host],
    searchQueries: (report?.keywordRankAudit?.rows || []).map((entry) => ({
      query: entry.query || entry.normalizedQuery || "",
      impressions: Number(entry.impressions || 0)
    })),
    fanOut,
    peopleAlsoAsk: await peopleAlsoAsk(env, access.ownerEmail, site.host),
    forumThreads: summary.forumThreads || []
  });
  const tracked = site.prompts.map((prompt) => prompt.text);
  const branded = brandedPromptIdeas({
    brandNames: [site.brand.name, ...site.brand.aliases].filter(Boolean),
    tracked,
    objections: summary.objections || [],
    aspects: summary.aspects || null,
    category: brandCategory({ local: site.local, tracked }),
    pages: Array.isArray(report?.pageSummaries) ? report.pageSummaries : []
  });
  return jsonNoStore({
    ok: true,
    ideas,
    branded,
    room: Math.max(0, AI_VISIBILITY_LIMITS.prompts - site.prompts.length),
    limit: DEPTH_LIMITS.ideas
  });
}

export async function getAiFollowUps(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const { questions, room } = await listFollowUps(env, row);
  const tier = await paidPlanKey(env, access.ownerEmail, access.accessMode);
  return jsonNoStore({
    ok: true,
    questions,
    room,
    limit: AI_VISIBILITY_LIMITS.prompts,
    autoTrack: Boolean(Number(row.follow_up_auto)),
    autoTrackLimit: autoTrackLimit(tier)
  });
}

export async function trackAiFollowUp(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const input = await readBody(request);
  const question = typeof input.question === "string" ? input.question : "";
  if (!question.trim()) return json({ error: "Send the question to track.", field: "question" }, 400);
  const { status, ...result } = await trackFollowUp(env, row, question);
  return result.ok ? jsonNoStore(result) : json({ ...result, field: "question" }, status);
}

export async function getAiVisibilityTopics(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const domain = registrableDomain(row.target_host);
  const [history, tagRows, run, report] = await Promise.all([
    readSerpSnapshots(env, access.ownerEmail, domain, { days: TOPIC_DAYS }),
    readTags(env, access.ownerEmail, domain),
    env.WAITLIST_DB.prepare(
      `SELECT summary_json, finished_at FROM ai_visibility_runs WHERE site_id = ? AND kind = 'full' AND status = 'done'
        AND summary_json IS NOT NULL ORDER BY started_at DESC LIMIT 1`
    )
      .bind(row.id)
      .first(),
    latestSavedReportForDelta(env, access, row.target_host, new Date().toISOString()).catch(() => null)
  ]);
  const latest = latestByKeyword(history);
  const volumes = report?.keywordVolumes?.keywords || [];
  const comparison = topicComparison({
    latest,
    tagRows,
    clusters: tagRows.length ? [] : topicClusters(latest, { volumes }),
    prompts: parseJson(run?.summary_json, null)?.prompts || [],
    domain
  });
  return jsonNoStore({
    ok: true,
    ranked: latest.length > 0,
    checked: Boolean(run),
    checkedAt: run?.finished_at || null,
    ...comparison
  });
}

const CONSENSUS_BACKLINKS = 500;

export async function getAiVisibilityConsensus(request, env) {
  const { access, row, response } = await siteAccess(request, env);
  if (response) return response;
  const site = siteFromRow(row);
  const [run, report, links] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT id, finished_at FROM ai_visibility_runs WHERE site_id = ? AND kind = 'full' AND status = 'done'
        ORDER BY started_at DESC LIMIT 1`
    )
      .bind(row.id)
      .first(),
    latestReport(env, access, row.target_host).catch(() => null),
    env.WAITLIST_DB.prepare(
      `SELECT source_url, source_host, anchor_text FROM backlink_edges WHERE owner_email = ? AND target_host IN (?, ?)
        ORDER BY updated_at DESC LIMIT ?`
    )
      .bind(access.ownerEmail, row.target_host, `www.${row.target_host}`, CONSENSUS_BACKLINKS)
      .all()
      .catch(() => ({ results: [] }))
  ]);
  const claims = report ? extractClaims(report, site) : [];
  const [samples, mentions] = await Promise.all([
    run ? runSamples(env, run.id) : [],
    report ? cachedMentions(env, report, [site.brand.name]).catch(() => []) : []
  ]);
  return jsonNoStore({
    ok: true,
    site: { id: site.id, host: site.host, brand: site.brand.name },
    hasReport: Boolean(report),
    checkedAt: run?.finished_at || null,
    ...consensusCheck({
      claims,
      samples,
      mentions,
      backlinks: links.results || [],
      host: site.host,
      brand: site.brand,
      competitors: site.competitors
    })
  });
}

export async function getAiVisibilitySentiment(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const [latest] = (await recentRuns(env, row.id, TREND_RUNS)).filter((run) => run.status === "done");
  const summary = latest?.summary;
  const site = siteFromRow(row);
  return jsonNoStore({
    ok: true,
    site: { id: site.id, host: site.host, brand: site.brand.name },
    checkedAt: latest?.finishedAt || null,
    sentiment: summary?.sentiment || null,
    objections: summary?.objections || [],
    aspects: summary?.aspects || null
  });
}

export async function getAiVisibilityCitedSources(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const [latest] = (await recentRuns(env, row.id, TREND_RUNS)).filter((run) => run.status === "done");
  const site = siteFromRow(row);
  return jsonNoStore({
    ok: true,
    site: { id: site.id, host: site.host, brand: site.brand.name },
    checkedAt: latest?.finishedAt || null,
    sources: latest?.summary?.citedSources || [],
    method: {
      ranking: "Cheapest per citation first; free placements first, then by citations.",
      valueScore: `Citations per $100. Free placements count as $${TIME_COST_USD} of your time.`,
      paidEstimate: `A site that sells posts but shows no price is assumed to charge $${PAID_POST_ESTIMATE_USD}.`
    }
  });
}

export async function getAiVisibilityTrend(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const view = await siteView(env, row);
  const summary = view.latest?.summary;
  return jsonNoStore({
    ok: true,
    site: { id: view.id, host: view.host, brand: view.brand.name },
    latest: summary
      ? {
          checkedAt: view.latest.finishedAt,
          mentionRate: summary.mentionRate,
          citationRate: summary.citationRate,
          share: summary.shareOfVoice?.find((entry) => entry.isBrand)?.share ?? 0,
          averagePosition: summary.averagePosition ?? null,
          lostCitations: summary.lostCitations || [],
          forumThreads: summary.forumThreads || [],
          chatgptVerdicts: summary.chatgptVerdicts || null
        }
      : null,
    trend: view.trend,
    daily: view.daily
  });
}

const EXPLORE_PROMPT_LENGTH = 400;

function exploreInput(input, on) {
  const prompt = String(input.prompt || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXPLORE_PROMPT_LENGTH);
  const wanted =
    Array.isArray(input.engines) && input.engines.length
      ? input.engines.map((value) => engineKey(value) || String(value))
      : on.map((e) => e.key);
  const engines = on.filter((engine) => wanted.includes(engine.key));
  const host = normalizeHost(input.host || "");
  const settings = cleanSiteSettings({
    host,
    brand: input.brand || (host ? brandFromHost(host) : ""),
    competitors: Array.isArray(input.competitors) ? input.competitors : []
  });
  const country = String(input.country || "")
    .trim()
    .toUpperCase();
  return { prompt, engines, unknown: wanted.filter((key) => !on.some((e) => e.key === key)), settings, host, country };
}

export async function exploreAiVisibility(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  const on = configuredEngines(env);
  if (!on.length) return json({ error: "AI answer engines aren't switched on yet.", code: "ENGINES_OFF" }, 503);
  const input = await readBody(request);
  const { prompt, engines, unknown, settings, host, country } = exploreInput(input, on);
  if (prompt.length < 3) return json({ error: "Send the question to ask as prompt.", field: "prompt" }, 400);
  if (country && !askMarket(country))
    return json({ error: "Send country as a two-letter code we cover, like GB or DE.", field: "country" }, 400);
  if (!engines.length)
    return json(
      { error: `None of those engines are on. On now: ${on.map((e) => e.key).join(", ")}.`, field: "engines" },
      400
    );
  const market = askMarket(country || (host ? await siteMarket(env, access.ownerEmail, host) : ""));
  const tier = await paidPlanKey(env, access.ownerEmail, access.accessMode);
  const cap = EXPLORE_DAILY_ANSWERS[tier] || 0;
  const day = new Date().toISOString().slice(0, 10);
  const used = Number(
    (
      await env.WAITLIST_DB.prepare(`SELECT answers FROM ai_visibility_explores WHERE owner_email = ? AND day = ?`)
        .bind(access.ownerEmail, day)
        .first()
    )?.answers || 0
  );
  const estimate = {
    ...exploreEstimate(
      engines.map((engine) => engine.key),
      answerUnitCosts(env, { measured: await recentAnswerCosts(env) })
    ),
    engines: engines.map((engine) => engine.key),
    askedFrom: market?.country || null,
    skipped: unknown,
    includedInPlan: true,
    dailyCap: cap,
    usedToday: used,
    leftToday: Math.max(0, cap - used)
  };
  if (input.confirm !== true)
    return jsonNoStore({
      ok: true,
      confirmRequired: true,
      estimate,
      message: `Asks ${estimate.answers} engine${estimate.answers === 1 ? "" : "s"} once each, about $${estimate.costUsd.toFixed(3)} of provider cost, included in the plan (${estimate.leftToday} of ${cap} answers left today). Send confirm: true to ask.`
    });
  const reserved = await env.WAITLIST_DB.prepare(
    `INSERT INTO ai_visibility_explores (owner_email, day, answers) VALUES (?, ?, ?) ON CONFLICT (owner_email, day)
      DO UPDATE SET answers = answers + excluded.answers WHERE answers + excluded.answers <= ?`
  )
    .bind(access.ownerEmail, day, engines.length, cap)
    .run();
  if (!reserved.meta?.changes)
    return json(
      {
        error: `That would pass today's ${cap} explore answers on this plan. ${Math.max(0, cap - used)} left; it resets at midnight UTC.`,
        code: "EXPLORE_CAP",
        estimate
      },
      429
    );
  const allowance = await monthlyAllowance(env, access.ownerEmail, tier);
  const billing = { owner: access.ownerEmail, plan: tier, allowance };
  const answers = await Promise.all(
    engines.map(async (engine) => {
      try {
        const answer = await askEngine(env, engine, prompt, undefined, { market, location: "", ...billing });
        const scored = settings.brand.name || host ? analyzeAnswer(answer, settings) : null;
        return {
          engine: engine.key,
          model: answer.model || engine.model,
          text: answer.text.slice(0, AI_VISIBILITY_LIMITS.answerExcerpt),
          citations: (answer.citations || []).slice(0, AI_VISIBILITY_LIMITS.citations),
          ...(answer.fanOut ? { fanOut: answer.fanOut } : {}),
          ...(answer.retrieved
            ? {
                retrieved: answer.retrieved.map((page) =>
                  host ? { ...page, own: hostMatches(citationHost(page), host) } : page
                )
              }
            : {}),
          ...(answer.brands ? { brands: answer.brands } : {}),
          ...(scored
            ? {
                mentioned: scored.mentioned,
                cited: scored.cited,
                position: scored.position ?? null,
                competitors: (scored.competitors || []).filter((row) => row.mentioned).map((row) => row.name)
              }
            : {})
        };
      } catch (caught) {
        console.warn("AI explore answer failed", engine.key, String(caught?.message || "").slice(0, 300));
        return { engine: engine.key, error: engineFailureText(caught) };
      }
    })
  );
  await recordSpend(env, access.ownerEmail, "explore-ai-answers", allowance);
  const failed = answers.filter((answer) => answer.error).length;
  if (failed)
    await env.WAITLIST_DB.prepare(
      `UPDATE ai_visibility_explores SET answers = MAX(0, answers - ?) WHERE owner_email = ? AND day = ?`
    )
      .bind(failed, access.ownerEmail, day)
      .run();
  const usedToday = used + engines.length - failed;
  return jsonNoStore({
    ok: true,
    prompt,
    estimate: { ...estimate, usedToday, leftToday: Math.max(0, cap - usedToday) },
    answers
  });
}

function demandFailure(error) {
  if (error instanceof ResearchError) return jsonNoStore({ error: error.message }, error.status);
  console.error("AI prompt data call failed", error);
  return jsonNoStore({ error: "The data provider didn't answer. Try again in a minute." }, 502);
}

const demandOff = () =>
  json({ error: "AI search volumes and mentions need the data provider to be set up.", code: "DATA_OFF" }, 503);

const cleanQuestion = (value) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXPLORE_PROMPT_LENGTH);

export async function getAiPromptVolumes(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  if (!researchOn(env)) return demandOff();
  const row = await ownedSite(env, access, siteIdFrom(request));
  if (!row) return json({ error: NOT_TRACKED }, 404);
  const input = await readBody(request);
  const site = siteFromRow(row);
  const extra = Array.isArray(input.keywords) ? input.keywords.map(cleanQuestion) : [];
  const list = [...new Set([...site.prompts.map((prompt) => cleanQuestion(prompt.text)), ...extra].filter(Boolean))];
  if (!list.length) return json({ error: "Track a question first, or send keywords.", field: "keywords" }, 400);
  if (list.length > AI_VOLUME_MAX_KEYWORDS)
    return json({ error: `Send at most ${AI_VOLUME_MAX_KEYWORDS} questions at once.`, field: "keywords" }, 400);
  const market = await siteMarket(env, row.owner_email, row.target_host);
  try {
    const result = await aiSearchVolumes(env, access, { keywords: list, market });
    return jsonNoStore({
      ok: true,
      market,
      costUsd: result.cached ? 0 : aiVolumeCostUsd(list.length),
      cached: result.cached,
      checkedAt: result.checkedAt,
      volumes: withAiVolumes(list, result.keywords).sort(
        (a, b) => (b.aiSearchVolume ?? -1) - (a.aiSearchVolume ?? -1) || a.prompt.localeCompare(b.prompt)
      )
    });
  } catch (error) {
    return demandFailure(error);
  }
}

export async function lookupAiMentions(request, env) {
  const { access, response } = await signedIn(request, env);
  if (response) return response;
  if (!(await aiVisibilityPlan(env, access)).included) return planLocked();
  if (!researchOn(env)) return demandOff();
  const input = await readBody(request);
  const target = mentionTarget(input.target);
  if (!target) return json({ error: "Send a domain like rival.com or a brand name as target.", field: "target" }, 400);
  const platform = mentionPlatform(input.platform);
  const country = String(input.country || "")
    .trim()
    .toUpperCase();
  if (country && !askMarket(country))
    return json({ error: "Send country as a two-letter code we cover, like GB or DE.", field: "country" }, 400);
  const host = normalizeHost(input.host || (target.kind === "domain" ? target.value : ""));
  const market = mentionMarket(
    platform,
    country || (host ? await siteMarket(env, access.ownerEmail, host) : "") || "US"
  );
  const allowance = await dataAllowanceForOwner(env, access.ownerEmail, access.accessMode);
  const estimate = {
    calls: 3,
    costUsd: LLM_MENTIONS_COST_USD,
    platform,
    platformLabel: LLM_PLATFORMS[platform],
    askedFrom: market,
    allowanceLeftUsd: Number.isFinite(allowance.leftUsd) ? allowance.leftUsd : null
  };
  if (input.confirm !== true)
    return jsonNoStore({
      ok: true,
      confirmRequired: true,
      estimate,
      message: `Looks up how ${LLM_PLATFORMS[platform]} mentions ${target.value} (${market}): about $${LLM_MENTIONS_COST_USD.toFixed(2)} from this month's data allowance, then free again for 7 days. Send confirm: true to look it up.`
    });
  try {
    const result = await llmMentions(env, access, { target, platform, market });
    return jsonNoStore({
      ok: true,
      estimate: { ...estimate, costUsd: result.cached ? 0 : estimate.costUsd },
      mentions: result
    });
  } catch (error) {
    return demandFailure(error);
  }
}

const ANSWER_EXPORT_DAYS = 90;
const ANSWER_EXPORT_ROWS = 5000;
const ANSWER_EXPORT_HEAD = [
  "Date",
  "Engine",
  "Model",
  "Question",
  "Ask",
  "Persona",
  "Place",
  "Result",
  "Your position",
  "Rivals named",
  "Links cited",
  "Answer excerpt"
];

/** @param {any} row */
function answerResult(row) {
  if (row.error) return "Not checked";
  if (row.mentioned && row.cited) return "Named and linked";
  if (row.mentioned) return "Named";
  return "Not named";
}

/** @description One dated row per AI answer, so a client can check every claim in a report against the answer behind it.
 * @param {any} row */
export function answerExportRow(row) {
  const rivals = parseJson(row.competitors_json, [])
    .filter((rival) => rival?.mentioned)
    .map((rival) => rival.name);
  const links = parseJson(row.citations_json, [])
    .map((citation) => (typeof citation === "string" ? citation : citation?.url))
    .filter(Boolean);
  return [
    String(row.created_at || "").slice(0, 10),
    PROVIDER_LABELS[row.provider] || row.provider,
    row.model || "",
    row.prompt || "",
    Number(row.repeat_index || 0) + 1,
    row.persona || "",
    row.place || "",
    answerResult(row),
    row.error ? "" : (row.position ?? ""),
    rivals,
    links,
    row.answer_excerpt || ""
  ];
}

export async function getAiVisibilityAnswersCsv(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  const since = new Date(Date.now() - ANSWER_EXPORT_DAYS * 86_400_000).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT provider, model, prompt, answer_excerpt, citations_json, mentioned, cited, position, competitors_json, error,
      created_at, repeat_index, persona, place FROM ai_visibility_samples WHERE site_id = ? AND created_at >= ?
      ORDER BY created_at DESC, item_index LIMIT ?`
  )
    .bind(row.id, since, ANSWER_EXPORT_ROWS)
    .all();
  const site = siteFromRow(row);
  const body = tableCsv([ANSWER_EXPORT_HEAD, ...(rows.results || []).map(answerExportRow)]);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="ai-answers-${site.host.replace(/[^a-z0-9.-]/gi, "")}-${day}.csv"`,
      "cache-control": "no-store"
    }
  });
}
