import {
  AI_VISIBILITY_CADENCE_DAYS,
  AI_VISIBILITY_LIMITS,
  brandFromHost,
  buildBuyerPrompts,
  cleanSiteSettings,
  citationHost,
  hostMatches,
  estimateMonthlyCost,
  normalizeHost
} from "../../../shared/ai-visibility.js";
import { keepSavedTags, tagPrompts } from "../../../shared/ai-prompt-tags.js";
import { MONTHLY_DATA_BUDGET_USD } from "../../../shared/spend-budget.js";
import {
  RUN_ANSWER_CAP,
  chatgptVerdicts,
  dailyTopFor,
  dailyTopLimit,
  dailyView,
  modelShifts,
  repeatLimit,
  siteFacts,
  trendMove,
  withWinBacks
} from "../../../shared/ai-visibility-depth.js";
import {
  answerUnitCosts,
  configuredEngines,
  engineStatus,
  judgeEngine,
  recentAnswerCosts,
  enginesOff,
  refreshEngineHealth
} from "../../lib/ai-answer-engines.js";
import { trendPoint } from "../../../shared/ai-visibility-trend.js";
import { withRateRanges } from "../../../shared/rate-range.js";
import { currentMarketRuns } from "../../../shared/ai-visibility-market.js";
import { siteMarket } from "../../lib/site-market.js";
import { sitePrompts } from "../../../shared/ai-visibility-local.js";
import { paidPlanKey } from "../../lib/spend-budget.js";
import { researchOn } from "../../lib/paid-research.js";
import { aiVisibilityPlan, runSamples, siteFromRow } from "../../lib/ai-visibility.js";
import { cleanCodingAgentSettings } from "../../../shared/coding-agent-visibility.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { filterVisible } from "../../lib/team-sites.js";
import {
  DAILY_DAYS,
  DAY_MS,
  signedIn,
  planLocked,
  promptLimitProblem,
  siteIdFrom,
  NOT_TRACKED,
  siteAccess,
  ownedSite,
  latestReport,
  recentRuns,
  recentRunsBySite,
  recentlyStarted,
  readBody,
  engineProblem
} from "./common.js";

/** @typedef {import("./common.js").SiteRuns} SiteRuns */
/** @typedef {import("../../lib/ai-visibility.js").VisibilitySiteRow} VisibilitySiteRow */

/** @param {Env} env
 * @param {VisibilitySiteRow} row
 * @param {{ detail?: boolean, runs?: SiteRuns | null }} [options] */
export async function siteView(env, row, { detail = false, runs: loaded = null } = {}) {
  const site = siteFromRow(row);
  const { full: runs, daily: dailyRuns } =
    loaded ||
    /** @type {SiteRuns} @description every asked id has an entry */ (
      (await recentRunsBySite(env, [site.id])).get(site.id)
    );
  const latest = runs.find((run) => run.status === "done") || null;
  const running = runs.find((run) => run.status === "running") || null;
  const dailyRunning = dailyRuns.find((run) => run.status === "running") || null;
  const base = {
    ...site,
    prompts: tagPrompts(site.prompts, site.brand),
    running: running ? { startedAt: running.startedAt, progress: running.progress } : null,
    dailyRunning: Boolean(dailyRunning),
    queued:
      !running &&
      site.status === "active" &&
      site.nextRunAt <= new Date().toISOString() &&
      configuredEngines(env).length > 0,
    daily: dailyView(
      dailyRuns.filter((run) => run.status === "done"),
      DAILY_DAYS
    ),
    canRunNow: !running && !dailyRunning && !recentlyStarted(runs[0]),
    latest: latest ? { id: latest.id, finishedAt: latest.finishedAt, summary: withRateRanges(latest.summary) } : null,
    market: await siteMarket(env, row.owner_email, row.target_host),
    trend: modelShifts(
      currentMarketRuns(runs.filter((run) => run.status === "done" && Number(run.summary?.answers) > 0))
        .reverse()
        .map(trendPoint)
    )
  };
  const view =
    /** @type {typeof base & { moves: Record<string, unknown>, answers?: Awaited<ReturnType<typeof runSamples>> }} */ (
      base
    );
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
    const summary = view.latest?.summary;
    if (summary && summary.chatgptVerdicts === undefined)
      summary.chatgptVerdicts = withWinBacks(
        chatgptVerdicts(view.answers, { ownHost: site.brand.host, hostOf: citationHost, matches: hostMatches }),
        summary.lostCitations
      );
  }
  return view;
}

/** @param {Request} request @param {Env} env */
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
  /** @type {D1Result<VisibilitySiteRow>} */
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

/** @param {Request} request @param {Env} env */
export async function getAiVisibilitySite(request, env) {
  const { row, response } = await siteAccess(request, env);
  if (response) return response;
  return jsonNoStore({ ok: true, site: await siteView(env, row, { detail: true }) });
}

/** @param {Awaited<ReturnType<typeof aiVisibilityPlan>>} plan */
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

/** @param {Request} request @param {Env} env */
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
  const benchmarkCompetitors = (report?.competitorBenchmark?.competitors || []).map(
    (/** @type {{ host?: string, url?: string }} */ entry) => ({
      url: entry.host || entry.url
    })
  );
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
      : buildBuyerPrompts({ brand: settings.brand, competitors: settings.competitors, report, focus: input.focus });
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
      ? json({ error: `${host} is already tracked.`, code: "ALREADY_TRACKED", field: "url" }, 409)
      : siteLimitReached(plan);
  }
  const row = /** @type {VisibilitySiteRow} @description inserted just above */ (await ownedSite(env, access, id));
  return jsonNoStore({ ok: true, site: await siteView(env, row) }, 201);
}

/** @param {Request} request @param {Env} env */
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
  const saved = /** @type {VisibilitySiteRow} @description updated just above */ (await ownedSite(env, access, row.id));
  return jsonNoStore({ ok: true, site: await siteView(env, saved) });
}

/** @param {Request} request @param {Env} env */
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

/** @param {Request} request @param {Env} env */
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
